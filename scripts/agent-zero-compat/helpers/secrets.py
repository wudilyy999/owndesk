"""Plugin-scoped credentials; canonical values stay encrypted on the OwnDesk host."""

import re
from typing import Dict, Iterator, Tuple, List, Set, Optional, Literal
from dataclasses import dataclass


# Streaming filter from agent0ai/agent-zero, MIT (a6e41ca5); see ../README.md.
def _is_api_key(key: str) -> bool:
    key = key.upper()
    return key.startswith("API_KEY_") or key.endswith(("_API_KEY", "_API_TOKEN"))


def _masking_values(key_to_value: Dict[str, str]) -> Iterator[Tuple[str, str]]:
    for key, value in key_to_value.items():
        if not isinstance(value, str) or not value:
            continue
        yield key, value
        # Providers select individual keys from these lists; substitution keeps the full value.
        if _is_api_key(key) and "," in value:
            for member in value.split(","):
                member = member.strip()
                if member:
                    yield key, member


@dataclass
class EnvLine:
    raw: str
    type: Literal["pair", "comment", "blank", "other"]
    key: Optional[str] = None
    value: Optional[str] = None
    inline_comment: Optional[str] = (
        None  # preserves trailing inline comment starting with '#'
    )


class StreamingSecretsFilter:
    """Stateful streaming filter that masks secrets on the fly.

    - Replaces full secret values with placeholders §§secret(KEY) when detected.
    - Holds the longest suffix of the current buffer that matches any secret prefix
      to avoid leaking partial secrets across chunks.
    - On finalize(), unresolved partials of at least min_trigger are masked with '***'.
    """

    def __init__(self, key_to_value: Dict[str, str], min_trigger: int = 3):
        self.min_trigger = max(1, int(min_trigger))
        # Map value -> key for placeholder construction
        self.value_to_key: Dict[str, str] = {
            v: k for k, v in _masking_values(key_to_value)
        }
        # Only keep non-empty values
        self.secret_values: List[str] = [v for v in self.value_to_key.keys() if v]
        # Precompute all prefixes for quick suffix matching
        self.prefixes: Set[str] = set()
        for v in self.secret_values:
            for i in range(1, len(v) + 1):
                self.prefixes.add(v[:i])
        self.max_len: int = max((len(v) for v in self.secret_values), default=0)

        # Internal buffer of pending text that is not safe to flush yet
        self.pending: str = ""

    def _replace_full_values(self, text: str) -> str:
        """Replace all full secret values with placeholders in the given text."""
        # Sort by length desc to avoid partial overlaps
        for val in sorted(self.secret_values, key=len, reverse=True):
            if not val:
                continue
            key = self.value_to_key.get(val, "")
            if key:
                text = text.replace(val, alias_for_key(key))
        return text

    def _longest_suffix_prefix(self, text: str) -> int:
        """Return length of longest suffix of text that is a known secret prefix.
        Returns 0 if none found."""
        max_check = min(len(text), self.max_len)
        for length in range(max_check, 0, -1):
            suffix = text[-length:]
            if suffix in self.prefixes:
                return length
        return 0

    def process_chunk(self, chunk: str) -> str:
        if not chunk:
            return ""

        self.pending += chunk

        # Replace any full secret occurrences first
        self.pending = self._replace_full_values(self.pending)

        # Determine the longest suffix that could still form a secret
        hold_len = self._longest_suffix_prefix(self.pending)
        if hold_len > 0:
            # Flush everything except the hold suffix
            emit = self.pending[:-hold_len]
            self.pending = self.pending[-hold_len:]
        else:
            # Safe to flush everything
            emit = self.pending
            self.pending = ""

        return emit

    def finalize(self) -> str:
        """Flush any remaining buffered text. If pending contains an unresolved partial
        (i.e., a prefix of a secret >= min_trigger), mask it with *** to avoid leaks."""
        if not self.pending:
            return ""

        hold_len = self._longest_suffix_prefix(self.pending)
        if hold_len >= self.min_trigger:
            safe = self.pending[:-hold_len]
            # Mask unresolved partial
            result = safe + "***"
        else:
            result = self.pending
        self.pending = ""
        return result


class SecretsManager:
    MASK_VALUE = "***"

    def __init__(self, context):
        self.context = context
        self.values = None

    def load_secrets(self):
        if self.values is None:
            self.values = self.context.host.call("secrets.load", {})
        return {**self.values, **self.context.host.secret_values}

    def get_keys(self):
        return list(self.load_secrets())

    def get_secrets_for_prompt(self):
        return "\n".join(alias_for_key(key) for key in self.get_keys())

    def replace_placeholders(self, text):
        values = self.load_secrets()
        return re.sub(r"§§secret\(([^)]+)\)", lambda m: values.get(m[1], m[0]), text)

    def expand(self, value):
        if isinstance(value, str):
            return self.replace_placeholders(value)
        if isinstance(value, dict):
            return {key: self.expand(item) for key, item in value.items()}
        if isinstance(value, list):
            return [self.expand(item) for item in value]
        return value

    def mask_values(self, text, placeholder="§§secret({key})"):
        for key, value in sorted(
            self.load_secrets().items(), key=lambda item: len(item[1]), reverse=True
        ):
            if value:
                text = text.replace(value, placeholder.format(key=key))
        return text


def alias_for_key(key, placeholder="§§secret({key})"):
    return placeholder.format(key=key.upper())


def get_secrets_manager(context=None):
    if context is None:
        from agent import AgentContext

        context = AgentContext.current()
    return SecretsManager(context)


def get_default_secrets_manager():
    return get_secrets_manager()


def get_project_secrets_manager(project_name, merge_with_global=False):
    return get_secrets_manager()
