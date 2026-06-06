import re
import os
from typing import List, Dict, Tuple, Optional
from collections import defaultdict
from pdfminer.high_level import extract_pages
from pdfminer.layout import LAParams, LTTextBox, LTTextLine, LTChar, LTRect, LTLine
from config import Config


class TextBox:
    __slots__ = ('x0', 'y0', 'x1', 'y1', 'text', 'page_num')

    def __init__(self, x0: float, y0: float, x1: float, y1: float, text: str, page_num: int):
        self.x0 = x0
        self.y0 = y0
        self.x1 = x1
        self.y1 = y1
        self.text = text
        self.page_num = page_num

    @property
    def center_x(self) -> float:
        return (self.x0 + self.x1) / 2

    @property
    def width(self) -> float:
        return self.x1 - self.x0


class ColumnDetector:
    COLUMN_GAP_RATIO = 0.02
    MIN_COLUMN_WIDTH_RATIO = 0.25
    X_CLUSTER_THRESHOLD = 30

    def __init__(self, page_width: float, page_height: float):
        self.page_width = page_width
        self.page_height = page_height

    def detect_columns(self, text_boxes: List[TextBox]) -> int:
        if not text_boxes:
            return 1

        boxes_by_x = sorted(text_boxes, key=lambda b: b.center_x)

        clusters = self._cluster_boxes_by_x(boxes_by_x)

        if len(clusters) <= 1:
            return 1

        valid_clusters = []
        for cluster_center, cluster_boxes in clusters:
            avg_width = sum(b.width for b in cluster_boxes) / len(cluster_boxes)
            if avg_width >= self.page_width * self.MIN_COLUMN_WIDTH_RATIO:
                valid_clusters.append(cluster_center)

        if len(valid_clusters) <= 1:
            return 1

        valid_clusters.sort()
        for i in range(len(valid_clusters) - 1):
            gap = valid_clusters[i + 1] - valid_clusters[i]
            if gap < self.page_width * 0.15:
                return 1

        return len(valid_clusters)

    def _cluster_boxes_by_x(self, boxes: List[TextBox]) -> List[Tuple[float, List[TextBox]]]:
        if not boxes:
            return []

        sorted_boxes = sorted(boxes, key=lambda b: b.center_x)
        clusters = [[sorted_boxes[0]]]

        for box in sorted_boxes[1:]:
            if box.center_x - clusters[-1][-1].center_x <= self.X_CLUSTER_THRESHOLD:
                clusters[-1].append(box)
            else:
                clusters.append([box])

        return [(sum(b.center_x for b in c) / len(c), c) for c in clusters]

    def get_column_boundaries(self, text_boxes: List[TextBox], num_columns: int) -> List[Tuple[float, float]]:
        if num_columns <= 1:
            return [(0, self.page_width)]

        sorted_centers = sorted(set(
            round(b.center_x / 5) * 5 for b in text_boxes
        ))

        if len(sorted_centers) < 2:
            return [(0, self.page_width)]

        boundary_positions = [0.0]
        gap_positions = []
        for i in range(len(sorted_centers) - 1):
            gap = sorted_centers[i + 1] - sorted_centers[i]
            gap_positions.append((gap, (sorted_centers[i] + sorted_centers[i + 1]) / 2))

        gap_positions.sort(reverse=True, key=lambda x: x[0])

        for i in range(min(num_columns - 1, len(gap_positions))):
            boundary_positions.append(gap_positions[i][1])

        boundary_positions.append(self.page_width)
        boundary_positions.sort()

        boundaries = []
        for i in range(len(boundary_positions) - 1):
            left = boundary_positions[i]
            right = boundary_positions[i + 1]
            if right - left >= self.page_width * self.MIN_COLUMN_WIDTH_RATIO:
                boundaries.append((left, right))

        return boundaries if boundaries else [(0, self.page_width)]


class TableDetector:
    MIN_CELLS = 4
    ALIGNMENT_TOLERANCE = 3

    def is_table_region(self, text_boxes: List[TextBox], page_width: float) -> bool:
        if len(text_boxes) < self.MIN_CELLS:
            return False

        x_starts = [b.x0 for b in text_boxes]
        y_starts = [b.y0 for b in text_boxes]

        x_clusters = self._cluster_values(x_starts, self.ALIGNMENT_TOLERANCE)
        y_clusters = self._cluster_values(y_starts, self.ALIGNMENT_TOLERANCE)

        return len(x_clusters) >= 2 and len(y_clusters) >= 2

    def extract_table_text(self, text_boxes: List[TextBox]) -> str:
        sorted_boxes = sorted(text_boxes, key=lambda b: (-b.y0, b.x0))

        y_clusters = self._cluster_values([b.y0 for b in sorted_boxes], self.ALIGNMENT_TOLERANCE * 2)

        rows = defaultdict(list)
        for box in sorted_boxes:
            cluster = min(y_clusters, key=lambda c: abs(c - box.y0))
            rows[cluster].append(box)

        table_lines = []
        for y in sorted(rows.keys(), reverse=True):
            row_boxes = sorted(rows[y], key=lambda b: b.x0)
            row_text = " | ".join(b.text.strip() for b in row_boxes)
            table_lines.append(row_text)

        return "\n".join(table_lines)

    def _cluster_values(self, values: List[float], threshold: float) -> List[float]:
        if not values:
            return []

        sorted_vals = sorted(values)
        clusters = [[sorted_vals[0]]]

        for v in sorted_vals[1:]:
            if v - clusters[-1][-1] <= threshold:
                clusters[-1].append(v)
            else:
                clusters.append([v])

        return [sum(c) / len(c) for c in clusters]


class TextPostProcessor:
    HYPHEN_PATTERN = re.compile(r'(\w)-\s*\n\s*(\w)')
    BROKEN_SENTENCE_PATTERN = re.compile(r'([。！？；\.\!\?\;])\s*\n\s*([A-Z\u4e00-\u9fff])')
    PAGE_MARKER_PATTERN = re.compile(r'---\s*Page\s+\d+\s*---')
    REPEATED_SHORT_LINES = re.compile(r'^(.{1,5})\s*\n(\1\s*\n){2,}')

    def fix_hyphenation(self, text: str) -> str:
        text = self.HYPHEN_PATTERN.sub(r'\1\2', text)
        return text

    def fix_broken_sentences(self, text: str) -> str:
        text = self.BROKEN_SENTENCE_PATTERN.sub(r'\1\n\2', text)
        return text

    def clean_whitespace(self, text: str) -> str:
        text = re.sub(r'[ \t]+', ' ', text)
        text = re.sub(r'\n[ \t]+', '\n', text)
        text = re.sub(r'[ \t]+\n', '\n', text)
        text = re.sub(r'\n{3,}', '\n\n', text)
        return text.strip()

    def remove_page_headers_footers(self, text: str) -> str:
        lines = text.split('\n')
        if len(lines) < 4:
            return text

        page_markers = []
        for i, line in enumerate(lines):
            if self.PAGE_MARKER_PATTERN.match(line.strip()):
                page_markers.append(i)

        if page_markers:
            result = []
            for i, line in enumerate(lines):
                if i not in page_markers:
                    result.append(line)
            return '\n'.join(result)

        return text

    def fix_paragraph_continuity(self, text: str) -> str:
        lines = text.split('\n')
        result = []
        i = 0

        while i < len(lines):
            line = lines[i].rstrip()

            if not line.strip():
                result.append('')
                i += 1
                continue

            if line.rstrip().endswith('-') and i + 1 < len(lines):
                next_line = lines[i + 1].lstrip()
                if next_line and next_line[0].islower():
                    merged = line.rstrip()[:-1] + next_line
                    result.append(merged)
                    i += 2
                    continue

            if line.rstrip()[-1:] not in '。！？；.!?;:' and i + 1 < len(lines):
                next_line = lines[i + 1].lstrip()
                if next_line and (next_line[0].islower() or next_line[0] in ',，、') and not next_line.startswith('---'):
                    if len(line) > 20 and not line.rstrip().endswith(('-', '—', '–')):
                        merged = line + next_line
                        result.append(merged)
                        i += 2
                        continue

            result.append(line)
            i += 1

        return '\n'.join(result)

    def process(self, text: str) -> str:
        text = self.fix_hyphenation(text)
        text = self.remove_page_headers_footers(text)
        text = self.fix_broken_sentences(text)
        text = self.fix_paragraph_continuity(text)
        text = self.clean_whitespace(text)
        return text


class PDFParser:
    def __init__(self, chunk_size: int = None, chunk_overlap: int = None):
        self.chunk_size = chunk_size or Config.CHUNK_SIZE
        self.chunk_overlap = chunk_overlap or Config.CHUNK_OVERLAP
        self.post_processor = TextPostProcessor()

    def _extract_text_boxes(self, pdf_path: str) -> Tuple[List[TextBox], Dict]:
        text_boxes = []
        page_info = {}

        laparams = LAParams(
            line_overlap=0.5,
            char_margin=2.0,
            line_margin=0.5,
            word_margin=0.1,
            boxes_flow=0.5,
            detect_vertical=False,
            all_texts=True
        )

        for page_num, page_layout in enumerate(extract_pages(pdf_path, laparams=laparams), 1):
            page_width = page_layout.width
            page_height = page_layout.height

            for element in page_layout:
                if isinstance(element, LTTextBox):
                    text = element.get_text().strip()
                    if text:
                        tb = TextBox(
                            x0=element.x0,
                            y0=element.y0,
                            x1=element.x1,
                            y1=element.y1,
                            text=text,
                            page_num=page_num
                        )
                        text_boxes.append(tb)

            page_info[page_num] = {
                'width': page_width,
                'height': page_height
            }

        return text_boxes, page_info

    def _extract_page_text_boxes(self, text_boxes: List[TextBox], page_num: int) -> List[TextBox]:
        return [b for b in text_boxes if b.page_num == page_num]

    def _reorder_page_by_columns(self, page_boxes: List[TextBox], page_width: float, page_height: float) -> List[
        TextBox]:
        if not page_boxes:
            return []

        detector = ColumnDetector(page_width, page_height)
        num_columns = detector.detect_columns(page_boxes)

        if num_columns <= 1:
            return sorted(page_boxes, key=lambda b: (-b.y0, b.x0))

        boundaries = detector.get_column_boundaries(page_boxes, num_columns)

        column_boxes = defaultdict(list)
        for box in page_boxes:
            assigned = False
            for col_idx, (left, right) in enumerate(boundaries):
                if left - 10 <= box.center_x <= right + 10:
                    column_boxes[col_idx].append(box)
                    assigned = True
                    break

            if not assigned:
                closest_col = min(range(len(boundaries)),
                                  key=lambda ci: abs(boundaries[ci][0] + boundaries[ci][1]) / 2 - box.center_x)
                column_boxes[closest_col].append(box)

        reordered = []
        for col_idx in sorted(column_boxes.keys()):
            col_boxes = sorted(column_boxes[col_idx], key=lambda b: (-b.y0, b.x0))
            reordered.extend(col_boxes)

        return reordered

    def _detect_and_format_tables(self, page_boxes: List[TextBox], page_width: float) -> List[TextBox]:
        table_detector = TableDetector()

        regions = self._group_nearby_boxes(page_boxes, threshold=15)

        result = []
        for region_boxes in regions:
            if table_detector.is_table_region(region_boxes, page_width):
                table_text = table_detector.extract_table_text(region_boxes)
                min_x0 = min(b.x0 for b in region_boxes)
                max_y0 = max(b.y0 for b in region_boxes)
                merged = TextBox(
                    x0=min_x0,
                    y0=max_y0,
                    x1=max(b.x1 for b in region_boxes),
                    y1=min(b.y1 for b in region_boxes),
                    text=table_text,
                    page_num=region_boxes[0].page_num
                )
                result.append(merged)
            else:
                result.extend(region_boxes)

        return result

    def _group_nearby_boxes(self, boxes: List[TextBox], threshold: float = 15) -> List[List[TextBox]]:
        if not boxes:
            return []

        sorted_boxes = sorted(boxes, key=lambda b: (-b.y0, b.x0))
        groups = [[sorted_boxes[0]]]

        for box in sorted_boxes[1:]:
            added = False
            for group in groups:
                for existing in group:
                    x_dist = min(abs(box.x0 - existing.x1), abs(box.x1 - existing.x0), abs(box.x0 - existing.x0))
                    y_dist = min(abs(box.y0 - existing.y1), abs(box.y1 - existing.y0), abs(box.y0 - existing.y0))

                    if x_dist <= threshold and y_dist <= threshold:
                        group.append(box)
                        added = True
                        break
                if added:
                    break

            if not added:
                groups.append([box])

        return groups

    def extract_text_from_pdf(self, pdf_path: str) -> str:
        text_boxes, page_info = self._extract_text_boxes(pdf_path)

        if not text_boxes:
            return ""

        all_page_nums = sorted(page_info.keys())
        page_texts = []

        for page_num in all_page_nums:
            page_boxes = self._extract_page_text_boxes(text_boxes, page_num)
            if not page_boxes:
                continue

            info = page_info[page_num]
            page_width = info['width']
            page_height = info['height']

            page_boxes = self._detect_and_format_tables(page_boxes, page_width)
            reordered = self._reorder_page_by_columns(page_boxes, page_width, page_height)

            page_text_lines = []
            for box in reordered:
                page_text_lines.append(box.text)

            page_text = "\n".join(page_text_lines)
            page_texts.append(f"\n\n--- Page {page_num} ---\n\n{page_text}")

        full_text = "".join(page_texts)
        full_text = self.post_processor.process(full_text)

        return full_text

    def _split_by_paragraphs(self, text: str) -> List[str]:
        paragraphs = re.split(r'\n\s*\n', text.strip())
        paragraphs = [p.strip() for p in paragraphs if p.strip()]

        merged = []
        i = 0
        while i < len(paragraphs):
            p = paragraphs[i]
            clean_p = re.sub(r'\n', ' ', p).strip()

            if i + 1 < len(paragraphs):
                next_p = re.sub(r'\n', ' ', paragraphs[i + 1]).strip()
                if clean_p and not clean_p[-1] in '。！？；.!?;:："' and len(clean_p) < self.chunk_size * 0.6:
                    if next_p and ((next_p[0].islower() or next_p[0] in ',，、') or (
                            clean_p.endswith(('的', '了', '和', '与', '在', '是', '有', '而', '但', '或', '及')))):
                        merged.append(clean_p + " " + next_p)
                        i += 2
                        continue

            merged.append(clean_p)
            i += 1

        return merged

    def _merge_paragraphs_to_chunks(self, paragraphs: List[str]) -> List[str]:
        chunks = []
        current_chunk = ""

        for para in paragraphs:
            para_clean = re.sub(r'\s+', ' ', para).strip()

            if len(current_chunk) + len(para_clean) + 1 <= self.chunk_size:
                if current_chunk:
                    current_chunk += " " + para_clean
                else:
                    current_chunk = para_clean
            else:
                if current_chunk:
                    chunks.append(current_chunk.strip())

                if len(para_clean) > self.chunk_size:
                    sub_chunks = self._split_long_paragraph(para_clean)
                    chunks.extend(sub_chunks[:-1])
                    current_chunk = sub_chunks[-1] if sub_chunks else ""
                else:
                    current_chunk = para_clean

                    if self.chunk_overlap > 0 and chunks:
                        overlap_text = self._get_overlap(chunks[-1])
                        if len(overlap_text) + len(current_chunk) + 1 <= self.chunk_size:
                            current_chunk = overlap_text + " " + current_chunk

        if current_chunk:
            chunks.append(current_chunk.strip())

        return chunks

    def _split_long_paragraph(self, text: str) -> List[str]:
        sub_chunks = []
        start = 0
        text_len = len(text)

        while start < text_len:
            end = min(start + self.chunk_size, text_len)

            if end < text_len:
                for sep in ['。', '！', '？', '.', '!', '?', '；', ';']:
                    last_sep = text.rfind(sep, start, end)
                    if last_sep > start:
                        end = last_sep + 1
                        break
                else:
                    last_space = text.rfind(' ', start, end)
                    if last_space > start:
                        end = last_space

            sub_chunk = text[start:end].strip()
            if sub_chunk:
                sub_chunks.append(sub_chunk)

            start = end

            if start < text_len and self.chunk_overlap > 0 and sub_chunks:
                overlap_start = max(0, start - self.chunk_overlap)
                start = overlap_start

        return sub_chunks

    def _get_overlap(self, previous_chunk: str) -> str:
        if len(previous_chunk) <= self.chunk_overlap:
            return previous_chunk
        overlap_start = len(previous_chunk) - self.chunk_overlap
        last_space = previous_chunk.rfind(' ', overlap_start)
        if last_space > overlap_start:
            return previous_chunk[last_space + 1:]
        return previous_chunk[overlap_start:]

    def parse_pdf(self, pdf_path: str) -> List[Dict]:
        print(f"[1/4] 正在解析 PDF: {pdf_path}")

        text_boxes, page_info = self._extract_text_boxes(pdf_path)
        print(f"    提取到 {len(text_boxes)} 个文本框，{len(page_info)} 页")

        for page_num, info in page_info.items():
            page_boxes = self._extract_page_text_boxes(text_boxes, page_num)
            if page_boxes:
                detector = ColumnDetector(info['width'], info['height'])
                num_cols = detector.detect_columns(page_boxes)
                col_label = f"双栏" if num_cols >= 2 else "单栏"
                print(f"    第 {page_num} 页: {col_label} 排版 ({len(page_boxes)} 个文本框)")

        raw_text = self.extract_text_from_pdf(pdf_path)
        print(f"    提取到 {len(raw_text)} 字符的原始文本")

        paragraphs = self._split_by_paragraphs(raw_text)
        print(f"    分割为 {len(paragraphs)} 个段落")

        chunks = self._merge_paragraphs_to_chunks(paragraphs)
        print(f"    合并为 {len(chunks)} 个文本块")

        result = []
        for i, chunk in enumerate(chunks):
            result.append({
                "id": i,
                "content": chunk,
                "char_count": len(chunk),
                "source": pdf_path
            })

        if result:
            print(f"    平均每块 {sum(c['char_count'] for c in result) // len(result)} 字符")
        return result


if __name__ == "__main__":
    Config.ensure_dirs()

    pdf_files = [f for f in os.listdir(Config.DATA_DIR) if f.lower().endswith('.pdf')]
    if not pdf_files:
        print(f"请将 PDF 文件放入 {Config.DATA_DIR} 目录")
    else:
        parser = PDFParser()
        sample_pdf = os.path.join(Config.DATA_DIR, pdf_files[0])
        chunks = parser.parse_pdf(sample_pdf)
        print(f"\n前 3 个文本块预览:")
        for i, chunk in enumerate(chunks[:3]):
            print(f"\n--- 块 {i + 1} (字符数: {chunk['char_count']}) ---")
            print(chunk['content'][:300] + ("..." if len(chunk['content']) > 300 else ""))
