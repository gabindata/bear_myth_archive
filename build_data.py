"""Generate the archive's static data from the final project workspace."""
import argparse
import json
import re
from collections import Counter
from pathlib import Path

from jsonschema import Draft202012Validator, ValidationError

ROOT = Path(__file__).resolve().parent
DEFAULT_SOURCE = ROOT.parent / "기말프로젝트"
# Keep the website's established selection when rebuilding from the full tagging file.
SELECTION_EXCLUSIONS = {
    "LJJ-08", "LJJ-11", "LJJ-12", "LJJ-14", "LJJ-26", "LJJ-27",
    "LJJ-28", "LJJ-29", "LJJ-30", "LJJ-33", "LJJ-35", "LJJ-42",
}
# KJS-01–02 use a Russian-language source. KJS-04–26 are from Kwak (2011).
PUBLICATION_EXCLUSIONS = {"KJS-01", "KJS-02"} | {f"KJS-{number:02d}" for number in range(4, 27)}
LJJ_FOOTNOTE_MARKER = re.compile(r"[⁰¹²³⁴⁵⁶⁷⁸⁹]+⁾")


def read(directory, filename):
    return json.loads((directory / filename).read_text(encoding="utf-8"))


def apply_reading_layout(value, rules):
    """Keep the source layers and reflow only reviewed joins in the web export."""
    if isinstance(value, dict):
        return {key: apply_reading_layout(item, rules) for key, item in value.items()}
    if isinstance(value, list):
        return [apply_reading_layout(item, rules) for item in value]
    if not isinstance(value, str):
        return value

    for left, right, separator in rules.get("join_lines", []):
        boundary = re.escape(left) + r"[ \t]*(?:\r?\n[ \t]*)+" + re.escape(right)
        value = re.sub(boundary, lambda _: left + separator + right, value)
    for old, new in rules.get("replace", []):
        value = value.replace(old, new)
    return value


def build(directory):
    schema = read(directory, "곰설화_공통스키마.schema.json")
    records = read(directory, "곰설화_통합아카이브_태깅본.json")
    citations = read(directory, "곰설화_파일2_이정재_태깅본.json")
    reading_layout = read(ROOT, "line_break_fixes.json")
    validator = Draft202012Validator(schema)
    for record in records:
        try:
            validator.validate(record)
        except ValidationError as error:
            raise ValueError(f"{record.get('id')}: {error.message}") from error

    by_id = {record["id"]: record for record in records}
    if len(by_id) != len(records):
        raise ValueError("통합본에 중복 ID가 있습니다.")
    for record in records:
        references = set(record.get("same_as") or [])
        if record.get("is_duplicate_of"):
            references.add(record["is_duplicate_of"])
        if references - by_id.keys() or record["id"] in references:
            raise ValueError(f"{record['id']}: 설화 참조를 확인하세요.")

    alternate_sources = {}
    for citation in citations:
        target = citation.get("is_duplicate_of")
        if target:
            if target not in by_id:
                raise ValueError(f"{citation['id']}: 정본 {target}을 찾을 수 없습니다.")
            alternate_sources.setdefault(target, []).append({
                "id": citation["id"],
                "citation": citation["source"]["citation"],
                "cited_in": citation["source"].get("cited_in"),
            })

    excluded_ids = SELECTION_EXCLUSIONS | PUBLICATION_EXCLUSIONS
    public_records = []
    exclusions = Counter()
    for record in records:
        bear = record.get("bear_present")
        if record.get("is_duplicate_of"):
            exclusions["duplicate"] += 1
        elif bear is not True:
            exclusions["absent" if bear is False else "pending"] += 1
        elif record["id"] in PUBLICATION_EXCLUSIONS:
            exclusions["publication"] += 1
        elif record["id"] in SELECTION_EXCLUSIONS:
            exclusions["selection"] += 1
        else:
            web_record = {
                "id": record["id"],
                "title": record.get("title", {}),
                "collection": record["collection"],
                "source": record["source"],
                "transmission": record.get("transmission", {}),
                "location": record.get("location", {}),
                "period": record.get("period", {}),
                "text": {
                    key: value for key, value in record.get("text", {}).items()
                    if key in {"original", "cleaned", "normalized", "summary", "translation_en"}
                    and value
                },
                "tags": record["tags"],
                "same_as": [ref for ref in record.get("same_as", []) if ref not in excluded_ids],
                "alternate_sources": alternate_sources.get(record["id"], []),
            }
            rules = reading_layout.get(record["id"])
            if rules:
                for key in ("text", "location", "tags"):
                    web_record[key] = apply_reading_layout(web_record[key], rules)
            if record["collection"] == "LJJ":
                web_record["text"] = {
                    key: LJJ_FOOTNOTE_MARKER.sub("", value)
                    for key, value in web_record["text"].items()
                }
            public_records.append(web_record)

    return {
        "source_count": len(records),
        "exclusions": dict(exclusions),
        "records": public_records,
    }


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--source", type=Path, default=DEFAULT_SOURCE)
    args = parser.parse_args()
    data = build(args.source)
    target = ROOT / "data" / "archive.json"
    target.parent.mkdir(exist_ok=True)
    target.write_text(json.dumps(data, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    print(f"{len(data['records'])}/{data['source_count']}건 → {target}")
