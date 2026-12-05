"""Pinned GraphRAG configuration. All model requests target the local Ollama instance."""
from pathlib import Path
from urllib.parse import urlsplit


def make_config(payload, folder):
    address = urlsplit(payload["url"])
    if address.scheme not in ("http", "https") or address.hostname not in ("127.0.0.1", "localhost", "::1") or address.username or address.password:
        raise ValueError("Only local Ollama is supported")
    from graphrag.config.models.graph_rag_config import GraphRagConfig
    model = {
        "model_provider": "ollama_chat", "api_base": payload["url"].rstrip("/"),
        "api_key": "ollama", "model": payload["model"],
        "call_args": {"temperature": 0, "timeout": 180, "max_tokens": 2000, "num_ctx": 8192, "keep_alive": "30m"},
        "retry": {"type": "exponential_backoff", "max_retries": 2, "base_delay": 2, "max_delay": 10},
    }
    if "gpt-oss" in payload["model"].lower():
        model["call_args"]["reasoning_effort"] = "low"
    else:
        model["call_args"]["think"] = False
    settings = {
        "completion_models": {"default_completion_model": model},
        "embedding_models": {"default_embedding_model": {**model, "model_provider": "ollama", "model": payload["embeddingModel"], "call_args": {}}},
        "concurrent_requests": 1,
        "input_storage": {"base_dir": str(folder / "input")},
        "output_storage": {"base_dir": str(folder / "output")},
        "update_output_storage": {"base_dir": str(folder / "updates")},
        "cache": {"type": "json", "storage": {"type": "file", "base_dir": str(folder / "cache")}},
        "reporting": {"type": "file", "base_dir": str(folder / "logs")},
        "vector_store": {"type": "lancedb", "db_uri": str(folder / "vectors")},
        "chunking": {"size": 100 if payload["method"] == "fast" else 1200, "overlap": 0, "encoding_model": "cl100k_base"},
        "extract_graph": {"max_gleanings": 0},
        "cluster_graph": {"use_lcc": False},
        "community_reports": {"max_length": 1000, "max_input_length": 5000},
        # Node embeds these descriptions with the existing normalized 256-dimensional model.
        "embed_text": {"names": []},
        "prune_graph": {"min_node_freq": 1, "min_node_degree": 1, "max_node_freq_std": None,
                        "max_node_degree_std": None, "min_edge_weight_pct": 0, "remove_ego_nodes": False, "lcc_only": False},
    }
    if payload["method"] == "fast":
        settings["extract_graph_nlp"] = {"concurrent_requests": 1, "text_analyzer": {
            "extractor_type": "syntactic_parser", "model_name": nlp_model(payload),
        }}
    return GraphRagConfig(**settings)


def nlp_model(payload):
    language = str(payload.get("language", "")).strip().lower()
    if not language:
        from langdetect import detect, DetectorFactory
        DetectorFactory.seed = 0
        language = detect(" ".join(fragment["text"] for fragment in payload["fragments"][:50]))
    if language in ("es", "español", "spanish", "spa") or language.startswith("es-"):
        return "es_core_news_sm"
    if language in ("en", "english", "eng", "inglés") or language.startswith("en-"):
        return "en_core_web_sm"
    raise ValueError("FastGraphRAG currently requires Spanish or English text")
