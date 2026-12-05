"""Opt-in smoke test running both official pipelines with mocked LLMs, not a real Ollama."""
import asyncio
import json
import os
from pathlib import Path
import tempfile
import unittest
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from threading import Thread


@unittest.skipUnless(os.environ.get("ABS_RUN_GRAPHRAG_SMOKE") == "1", "requires the isolated GraphRAG runtime")
class PipelineSmokeTests(unittest.TestCase):
    def test_production_worker_uses_only_the_configured_local_chat_endpoint(self):
        from worker import index_file
        requests = []

        class LocalModel(BaseHTTPRequestHandler):
            def log_message(self, *args):
                pass

            def do_POST(self):
                body = json.loads(self.rfile.read(int(self.headers["Content-Length"])))
                requests.append((self.path, body))
                if self.path == '/api/show':
                    self.send_response(200)
                    self.send_header('Content-Type', 'application/json')
                    self.end_headers()
                    self.wfile.write(json.dumps({"model_info": {"qwen3.context_length": 8192}, "capabilities": ["completion"], "template": ""}).encode())
                    return
                if body.get("format"):
                    content = json.dumps({"title": "Alice and Bob", "summary": "A gift.", "rating": 5,
                                          "rating_explanation": "Friends meet.", "findings": [{"summary": "Watch", "explanation": "Bob gives Alice a watch."}]})
                else:
                    content = '("entity"<|>"ALICE"<|>"PERSON"<|>"A traveler.")##("entity"<|>"BOB"<|>"PERSON"<|>"A friend.")##("relationship"<|>"ALICE"<|>"BOB"<|>"Friends exchanging a watch."<|>8)<|COMPLETE|>'
                result = {"model": body["model"], "created_at": "2026-11-30T00:00:00Z", "done": True, "done_reason": "stop",
                          "message": {"role": "assistant", "content": content}, "prompt_eval_count": 20, "eval_count": 20}
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.end_headers()
                self.wfile.write(json.dumps(result).encode())

        base = Path(os.environ["ABS_GRAPHRAG_TEST_DIR"])
        base.mkdir(parents=True, exist_ok=True)
        folder = Path(tempfile.mkdtemp(prefix="local-provider-", dir=base))
        server = ThreadingHTTPServer(("127.0.0.1", 0), LocalModel)
        thread = Thread(target=server.serve_forever, daemon=True)
        thread.start()
        try:
            payload = {"url": f"http://127.0.0.1:{server.server_port}", "method": "standard", "model": "qwen3:8b",
                       "embeddingModel": "fixture-embedding", "language": "en",
                       "fragments": [{"section": i, "start": 0, "end": 20, "text": f"Alice and Bob exchange a watch in London. Meeting {i}."} for i in range(3)]}
            source = folder / "input.json"
            source.write_text(json.dumps(payload), encoding="utf-8")
            result = asyncio.run(index_file(source))
            self.assertGreater(result["entities"], 0)
            self.assertTrue(requests)
            self.assertTrue({route for route, _ in requests}.issubset({"/api/chat", "/api/show"}))
            chats = [body for route, body in requests if route == '/api/chat']
            self.assertTrue(chats)
            self.assertTrue(all(body["options"]["num_ctx"] == 8192 and body["keep_alive"] == "30m" for body in chats))
            self.assertTrue(all(body["think"] is False for body in chats))
        finally:
            server.shutdown()
            server.server_close()
            thread.join(timeout=2)

    def test_standard_and_fast_official_pipelines_keep_passage_evidence(self):
        from graphrag.api.index import build_index
        from graph_config import make_config
        from worker import make_documents
        from export_graph import export_tables
        import pandas as pd

        base = Path(os.environ["ABS_GRAPHRAG_TEST_DIR"])
        base.mkdir(parents=True, exist_ok=True)
        self.assertTrue(base.is_absolute())
        for method, language in (("standard", "en"), ("fast", "en"), ("fast", "es")):
            with self.subTest(method=method, language=language):
                folder = Path(tempfile.mkdtemp(prefix=method + "-", dir=base))
                payload = {"url": "http://127.0.0.1:11434", "method": method, "model": "fixture-model",
                           "embeddingModel": "fixture-embedding", "language": language}
                config = make_config(payload, folder)
                extraction = '("entity"<|>"ALICE"<|>"PERSON"<|>"Alice is a traveler.")##("entity"<|>"BOB"<|>"PERSON"<|>"Bob gives Alice a watch.")##("relationship"<|>"ALICE"<|>"BOB"<|>"Bob gives Alice a watch."<|>8)<|COMPLETE|>'
                report = json.dumps({"title": "Alice and Bob", "summary": "Bob gives Alice a watch.", "rating": 5.0,
                                     "rating_explanation": "A meeting.", "findings": [{"summary": "A gift", "explanation": "Bob gives Alice a watch."}]})
                default = config.completion_models["default_completion_model"]
                default.model_provider = "openai"  # Mock tokenizer has no Ollama metadata dependency.
                config.embedding_models["default_embedding_model"].model_provider = "openai"
                default.type = "mock"
                default.mock_responses = [extraction]
                for key, content in (("report_model", report), ("summary_model", "Alice and Bob meet to exchange a watch.")):
                    config.completion_models[key] = default.model_copy(deep=True)
                    config.completion_models[key].model = key
                    config.completion_models[key].mock_responses = [content]
                config.community_reports.completion_model_id = "report_model"
                config.summarize_descriptions.completion_model_id = "summary_model"
                texts = [
                    "Alice met Bob in London. Bob gave Alice a watch in London.",
                    "Bob traveled with Alice to London. Alice thanked Bob for the watch.",
                    "Alice wears the watch. Bob and Alice remember their journey to London."]
                if language == "es":
                    texts = ["Alicia se reunió con Roberto en Madrid. Roberto regaló un reloj a Alicia.",
                             "Roberto viajó con Alicia a Madrid. Alicia agradeció el reloj a Roberto.",
                             "Alicia lleva el reloj. Alicia y Roberto recuerdan el viaje a Madrid."]
                fragments = [{"section": i, "start": 0, "end": 20, "text": text} for i, text in enumerate(texts)]

                async def execute():
                    results = await build_index(config, method=method, input_documents=pd.DataFrame(make_documents(fragments, method)))
                    self.assertTrue(results)
                    self.assertTrue(all(result.error is None for result in results), str([(result.workflow, result.error) for result in results]))
                    await export_tables(config, folder / "export.json")

                asyncio.run(execute())
                graph = json.loads((folder / "export.json").read_text(encoding="utf-8"))
                self.assertGreater(len(graph["nodes"]), 0)
                self.assertGreater(len(graph["edges"]), 0)
                ids = {identifier for node in graph["nodes"] for identifier in node["fragments"]}
                self.assertTrue(ids)
                self.assertTrue(ids.issubset({0, 1, 2}))


if __name__ == "__main__":
    unittest.main()
