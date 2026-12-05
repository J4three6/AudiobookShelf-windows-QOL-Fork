"""Export graph evidence as original passage IDs, never as generated citations."""
import json


def export_rows(entities, relationships, communities, reports, text_units, documents=None):
    mapping = {}
    for row in documents or []:
        raw = row.get("raw_data")
        if isinstance(raw, str) and raw:
            mapping[str(row["id"])] = json.loads(raw)["passage_ids"]
    units = {str(row["id"]): mapping.get(str(row["document_id"]), [int(str(row["document_id"]).removeprefix("passage-"))]) for row in text_units}

    def fragments(ids):
        if ids is None:
            ids = []
        if isinstance(ids, str):
            ids = json.loads(ids)
        return sorted({position for identifier in ids if str(identifier) in units for position in units[str(identifier)]})

    nodes = [{"title": row["title"], "description": row.get("description") or row["title"],
              "fragments": fragments(row.get("text_unit_ids"))} for row in entities]
    edges = [{"source": row["source"], "target": row["target"],
              "fragments": fragments(row.get("text_unit_ids"))} for row in relationships]
    mapping = {str(row["community"]): fragments(row.get("text_unit_ids")) for row in communities}
    summaries = [{"title": row["title"], "summary": row.get("summary") or "",
                  "fragments": mapping.get(str(row["community"]), [])} for row in reports]
    return {"nodes": nodes, "edges": edges, "communities": summaries}


async def export_tables(config, destination):
    from graphrag_storage import create_storage
    from graphrag_storage.tables.table_provider_factory import create_table_provider

    provider = create_table_provider(config.table_provider, create_storage(config.output_storage))

    async def rows(name):
        result = []
        async with provider.open(name) as table:
            async for row in table:
                result.append(row)
        return result

    graph = export_rows(await rows("entities"), await rows("relationships"), await rows("communities"),
                        await rows("community_reports"), await rows("text_units"), await rows("documents"))
    if not graph["nodes"]:
        raise ValueError("GraphRAG produced no entities")
    destination.write_text(json.dumps(graph, ensure_ascii=False), encoding="utf-8")
    return {"entities": len(graph["nodes"]), "relationships": len(graph["edges"])}
