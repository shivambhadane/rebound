import pytest

from text import MAX_SENTENCE, build_pages, clean, split_sentences


@pytest.mark.parametrize("source, expected", [
    ("तो घरी गेला। आई वाट पाहत होती॥", ["तो घरी गेला।", "आई वाट पाहत होती॥"]),
    ("वह चला गया।फिर लौटा।", ["वह चला गया।", "फिर लौटा।"]),
    ("तो घरी गेला. आई वाट पाहत होती.", ["तो घरी गेला.", "आई वाट पाहत होती."]),
    ("“कुठे चाललास?” आईने विचारले.", ["“कुठे चाललास?”", "आईने विचारले."]),
    ("“Stop!” he said. She stopped.", ["“Stop!” he said.", "She stopped."]),
    ("It cost 3.5 rupees. Too much!", ["It cost 3.5 rupees.", "Too much!"]),
    ("वजन १.५ किलो होते. तो हसला.", ["वजन १.५ किलो होते.", "तो हसला."]),
    ("Dr. Rao met J. K. Rowling. I left.", ["Dr. Rao met J. K. Rowling.", "I left."]),
    ("डॉ. जोशी आले. पु. ल. देशपांडे हसले.", ["डॉ. जोशी आले.", "पु. ल. देशपांडे हसले."]),
    ("हो. मी येतो.", ["हो.", "मी येतो."]),
    ("He waited... then left. The end", ["He waited... then left.", "The end"]),
    ("It was I. He knew.", ["It was I.", "He knew."]),
    ("१. पहिला धडा", ["१. पहिला धडा"]),
    ("तो थांबला. …", ["तो थांबला. …"]),
    ("* * *", []),
])
def test_sentences(source, expected):
    assert split_sentences(source) == expected


def test_long_sentences_are_cut_without_losing_words():
    source = " ".join(["शब्द,"] * 400)
    parts = split_sentences(source)
    assert all(len(part) <= MAX_SENTENCE for part in parts)
    assert " ".join(parts) == source


def test_clean_undoes_line_wrapping():
    assert clean("a wonder-\nful  day\nout") == "a wonderful day out"
    assert clean("वह गया |\nफिर आया ।") == "वह गया। फिर आया।"


def block(text, tag="paragraph", order=None):
    return {"text": text, "layout_tag": tag, "reading_order": order}


def texts(page):
    return [" ".join(p["sentences"]) for p in page["paragraphs"]]


def test_page_furniture_is_removed():
    pages = build_pages([
        {"number": 2, "blocks": [block("श्यामची आई १३"), block("दुसरे पान."), block("१३", "Page Number")]},
        {"number": 1, "blocks": [
            block("पहिले पान.", order=3), block("रात्र पहिली", "section-title", 2),
            block("श्यामची आई १२", "paragraph", 1), block("- १२ -", order=4),
            block("a river", "image", 5),
        ]},
    ])
    assert [p["number"] for p in pages] == [1, 2]
    assert texts(pages[0]) == ["रात्र पहिली", "पहिले पान."]
    assert texts(pages[1]) == ["दुसरे पान."]


def test_header_above_a_page_number_is_removed():
    pages = build_pages([
        {"number": n, "blocks": [block(str(n)), block("My Book"), block(f"Story {n}.")]} for n in (1, 2)
    ])
    assert [texts(p) for p in pages] == [["Story 1."], ["Story 2."]]


def test_repeated_sentence_and_numbered_title_stay():
    pages = build_pages([
        {"number": n, "blocks": [block("१", "section-title"), block("तो हसला.")]} for n in (1, 2)
    ])
    assert texts(pages[0]) == ["१", "तो हसला."]


def test_header_of_several_lines_is_removed_without_layout_tags():
    header = ["Akyildiz", "Book Review, August 2025: Pages 36–39 All Rights Reserved", "Research Notes Series 2025"]
    pages = build_pages([
        {"number": n, "blocks": [block(header[0], "headline")] + [block(h) for h in header[1:]] + [block(f"Story {n} begins here.")]} for n in (1, 2)
    ])
    assert [texts(p) for p in pages] == [["Story 1 begins here."], ["Story 2 begins here."]]


def test_numbered_chapter_titles_stay():
    pages = build_pages([
        {"number": n, "blocks": [block(f"Chapter {n}", "headline"), block("It began.")]} for n in (1, 2)
    ])
    assert [texts(p)[0] for p in pages] == ["Chapter 1", "Chapter 2"]


def test_markdown_signs_are_removed():
    assert clean("‘*self-esteem and\nself-confidence*’ and **bold**") == "‘self-esteem and self-confidence’ and bold"
    assert clean("## The Kite") == "The Kite"
    assert clean("2 * 3 = 6") == "2 * 3 = 6"


def test_a_title_joined_to_the_running_header_is_kept():
    def page(number, header):
        return {"number": number, "blocks": [{"text": header, "layout_tag": "header"}, {"text": f"Line {number} here."}]}

    pages = build_pages([page(1, "My Reader 47\n\nभीगा मुसाफ़िर")])
    assert pages[0]["paragraphs"][0] == {"kind": "title", "sentences": ["भीगा मुसाफ़िर"]}
    # The same words on every page are a header, not a title.
    pages = build_pages([page(n, f"{n}\n\nMy Reader") for n in (1, 2)])
    assert [len(p["paragraphs"]) for p in pages] == [1, 1]
