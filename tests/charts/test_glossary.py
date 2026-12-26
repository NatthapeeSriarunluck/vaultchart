"""The Method page shows the definitions of GLOSSARY.md, word for word."""
from scripts.charts import glossary


def test_the_browsers_copy_is_what_the_glossary_says():
    assert glossary.TYPESCRIPT.read_bytes().decode("utf-8") == glossary.write()


def test_every_term_has_its_definition_and_none_of_the_words_to_avoid():
    text = glossary.SOURCE.read_text(encoding="utf-8")
    found = glossary.read(text)
    terms = [name for _, group in found for name, _ in group]
    assert [title for title, _ in found] == [line[4:] for line in text.splitlines() if line.startswith("### ")] and all(group for _, group in found)
    assert terms == [line[2:-3] for line in text.splitlines() if line.startswith("**") and line.endswith("**:")] and len(terms) == len(set(terms)) > 20
    assert all(said and "_Avoid_" not in said and "\n" not in said for _, group in found for _, said in group)


def test_a_definition_over_two_lines_becomes_one():
    assert glossary.read("## Language\n\n### Money\n\n**Cash**:\nMoney in no\n**Holding**.\n_Avoid_: float\n") == [("Money", [("Cash", "Money in no **Holding**.")])]
