"""Fast unit tests independent of Ollama and GraphRAG's large runtime."""
import unittest
import json
from pathlib import Path
from export_graph import export_rows
from graph_config import make_config, nlp_model
from worker import make_documents


class GraphMappingTests(unittest.TestCase):
    def test_standard_groups_narrative_context_without_losing_passage_provenance(self):
        fragments = [{"section": 0, "start": i * 104, "end": (i + 1) * 104, "text": " ".join([str(i)] * 104)} for i in range(7)]
        documents = make_documents(fragments, "standard")
        self.assertEqual(len(documents), 2)
        self.assertEqual(json.loads(documents[0]["raw_data"])["passage_ids"], [0, 1, 2, 3, 4])
        self.assertEqual(json.loads(documents[1]["raw_data"])["passage_ids"], [5, 6])
        result = export_rows([{"title": "Ana", "text_unit_ids": ["unit"]}], [], [], [],
                             [{"id": "unit", "document_id": "passage-0"}], documents)
        self.assertEqual(result["nodes"][0]["fragments"], [0, 1, 2, 3, 4])

    def test_chapter_end_is_not_lost_when_it_overlaps_the_previous_passage(self):
        fragments = [{"section": 1, "start": 0, "end": 104, "text": "beginning"},
                     {"section": 1, "start": 52, "end": 150, "text": "ending"}]
        self.assertEqual([doc["id"] for doc in make_documents(fragments)], ["passage-0", "passage-1"])

    def test_graph_evidence_maps_back_to_original_passage_ids(self):
        result = export_rows(
            [{"title": "Ana", "text_unit_ids": ["unit1"]}],
            [{"source": "Ana", "target": "Luis", "text_unit_ids": ["unit2"]}],
            [{"community": 0, "text_unit_ids": ["unit1", "unit2"]}],
            [{"community": 0, "title": "Meeting", "summary": "Ana meets Luis"}],
            [{"id": "unit1", "document_id": "passage-12"}, {"id": "unit2", "document_id": "passage-18"}])
        self.assertEqual(result["nodes"][0]["fragments"], [12])
        self.assertEqual(result["edges"][0]["fragments"], [18])
        self.assertEqual(result["communities"][0]["fragments"], [12, 18])

    def test_remote_model_endpoints_are_rejected_before_importing_the_runtime(self):
        with self.assertRaisesRegex(ValueError, "local Ollama"):
            make_config({"url": "https://example.com"}, Path("unused"))

    def test_fast_uses_spanish_and_english_nlp_models(self):
        self.assertEqual(nlp_model({"language": "es"}), "es_core_news_sm")
        self.assertEqual(nlp_model({"language": "en-US"}), "en_core_web_sm")
        with self.assertRaises(ValueError):
            nlp_model({"language": "unsupported"})


if __name__ == "__main__":
    unittest.main()
