"""Run official Microsoft GraphRAG indexing; stdout is a bounded JSON protocol."""
import argparse
import asyncio
import contextlib
import importlib.metadata
import json
import os
import sys
import traceback
from pathlib import Path

from graph_config import make_config
from export_graph import export_tables

VERSION = "3.3.0"


async def index_file(input_file):
    import pandas as pd
    from graphrag.api.index import build_index

    payload = json.loads(input_file.read_text(encoding="utf-8"))
    if payload.get("method") not in ("standard", "fast"):
        raise ValueError("Invalid GraphRAG method")
    folder = input_file.parent.resolve()
    config = make_config(payload, folder)
    # LiteLLM's tokenizer metadata lookups must use the same local server as chat requests.
    os.environ["OLLAMA_API_BASE"] = payload["url"]
    documents = make_documents(payload["fragments"], payload["method"])
    if not documents:
        raise ValueError("No readable EPUB passages")
    results = await build_index(config, method=payload["method"], input_documents=pd.DataFrame(documents))
    if not results or any(result.error is not None for result in results):
        raise ValueError("GraphRAG indexing pipeline failed")
    return await export_tables(config, folder / "export.json")


def make_documents(fragments, method="fast"):
    # The EPUB index overlaps passages; keep the final overlap so chapter endings are not lost.
    documents = []
    ends = {}
    for position, fragment in enumerate(fragments):
        section = fragment["section"]
        next_fragment = fragments[position + 1] if position + 1 < len(fragments) else None
        if fragment["start"] < ends.get(section, 0) and next_fragment and next_fragment["section"] == section:
            continue
        ends[section] = fragment["end"]
        documents.append({"id": f"passage-{position}", "title": fragment.get("chapter") or f"Passage {position}",
                          "text": fragment["text"], "creation_date": "", "raw_data": None})
    if method != "standard":
        return documents
    # Standard needs broader narrative context, while Fast benefits from small text units.
    grouped = []
    for document in documents:
        position = int(document["id"].removeprefix("passage-"))
        fragment = fragments[position]
        boundary = (fragment["section"], fragment.get("chapter", ""))
        count = len(document["text"].split())
        if not grouped or grouped[-1]["boundary"] != boundary or grouped[-1]["words"] + count > 600:
            grouped.append({"document": {**document, "text": ""}, "ids": [], "boundary": boundary, "words": 0})
        group = grouped[-1]
        group["document"]["text"] += ("\n" if group["ids"] else "") + document["text"]
        group["ids"].append(position)
        group["words"] += count
    for group in grouped:
        group["document"]["raw_data"] = json.dumps({"passage_ids": group["ids"]})
    return [group["document"] for group in grouped]


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--probe", action="store_true")
    parser.add_argument("--index", type=Path)
    args = parser.parse_args()
    try:
        if importlib.metadata.version("graphrag") != VERSION:
            raise ValueError("GraphRAG runtime version mismatch")
        with contextlib.redirect_stdout(sys.stderr):
            if args.probe:
                import graphrag.api.index  # Verify dependencies, not only wheel metadata.
                result = {"version": VERSION}
            elif args.index:
                result = asyncio.run(index_file(args.index.resolve()))
            else:
                raise ValueError("Missing GraphRAG operation")
        print(json.dumps(result))
    except Exception:
        if args.index:
            (args.index.parent / "worker-error.log").write_text(traceback.format_exc(), encoding="utf-8")
        # Detailed pipeline logs stay in this book's local index directory.
        print(json.dumps({"error": "GraphRAG operation failed; check the local index logs"}))
        sys.exit(1)


if __name__ == "__main__":
    main()
