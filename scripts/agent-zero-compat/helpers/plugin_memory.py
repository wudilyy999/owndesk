"""Agent Zero Memory interface backed by OwnDesk's existing memory records.

Similarity uses actual term-vector cosine scores; no embedding model is implicitly called.
"""

from dataclasses import dataclass, field
from enum import Enum
import math
import re
from collections import Counter


@dataclass
class Document:
    page_content: str
    metadata: dict = field(default_factory=dict)
    id: str | None = None


class Memory:
    class Area(Enum):
        MAIN = "main"
        FRAGMENTS = "fragments"
        SOLUTIONS = "solutions"

    def __init__(self, agent):
        if agent.host is None:
            raise RuntimeError("This task has no plugin host service")
        self.host = agent.host
        self.db = self

    @staticmethod
    async def get(agent):
        return Memory(agent)

    async def insert_text(self, text, metadata=None):
        return (
            await self.host.acall(
                "memory.insert",
                {"documents": [{"text": text, "metadata": metadata or {}}]},
            )
        )[0]

    async def insert_documents(self, docs):
        return await self.host.acall(
            "memory.insert",
            {
                "documents": [
                    {"text": d.page_content, "metadata": d.metadata} for d in docs
                ]
            },
        )

    async def update_documents(self, docs):
        return await self.host.acall(
            "memory.update",
            {
                "documents": [
                    {
                        "id": d.metadata["id"],
                        "text": d.page_content,
                        "metadata": d.metadata,
                    }
                    for d in docs
                ]
            },
        )

    async def delete_documents_by_ids(self, ids):
        docs = await self.host.acall("memory.read", {"ids": ids})
        if docs:
            await self.host.acall(
                "memory.delete", {"documents": [{"id": d["id"]} for d in docs]}
            )
        return [self.document(d) for d in docs]

    @staticmethod
    def document(row):
        return Document(row["text"], row["metadata"], row["id"])

    def get_document_by_id(self, id):
        rows = self.host.call("memory.read", {"ids": [id]})
        return self.document(rows[0]) if rows else None

    def get_by_ids(self, ids):
        if isinstance(ids, str):
            ids = [ids]
        return [self.document(d) for d in self.host.call("memory.read", {"ids": ids})]

    async def aget_by_ids(self, ids):
        return [
            self.document(d)
            for d in await self.host.acall("memory.read", {"ids": list(ids)})
        ]

    def get_all_docs(self):
        return {d["id"]: self.document(d) for d in self.host.call("memory.read", {})}

    async def search_similarity_threshold_with_scores(
        self, query, limit, threshold, filter=""
    ):
        rows = await self.host.acall("memory.read", {})
        terms = Counter(re.findall(r"\w+", query.casefold()))
        result = []
        for row in rows:
            if filter:
                from simpleeval import simple_eval

                if not simple_eval(filter, names=row["metadata"], functions={}):
                    continue
            counts = Counter(re.findall(r"\w+", row["text"].casefold()))
            denominator = math.sqrt(
                sum(n * n for n in terms.values()) * sum(n * n for n in counts.values())
            )
            score = (
                sum(n * counts[word] for word, n in terms.items()) / denominator
                if denominator
                else 0
            )
            if score >= threshold:
                result.append((self.document(row), score))
        result.sort(key=lambda item: item[1], reverse=True)
        return result[:limit]

    async def search_similarity_threshold(
        self, query, limit, threshold, filter="", embedding=None
    ):
        if embedding is not None:
            raise ValueError(
                "This memory adapter uses term-vector cosine; externally supplied embeddings require a configured embedding backend"
            )
        return [
            d
            for d, _ in await self.search_similarity_threshold_with_scores(
                query, limit, threshold, filter
            )
        ]

    async def delete_documents_by_query(self, query, threshold, filter="", **kwargs):
        docs = await self.search_similarity_threshold(query, 100, threshold, filter)
        return await self.delete_documents_by_ids([d.metadata["id"] for d in docs])

    @staticmethod
    def format_docs_plain(docs):
        return [
            "\n".join(f"{k}: {v}" for k, v in d.metadata.items())
            + "\nContent: "
            + d.page_content
            for d in docs
        ]
