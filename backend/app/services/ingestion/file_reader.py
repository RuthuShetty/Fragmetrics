"""Safe CSV and XLSX reader without executing Excel formulas or macros."""

import io
from typing import List, Optional, Tuple
import openpyxl
import pandas as pd


class FileIngestionError(Exception):
    """Raised when uploaded file cannot be safely parsed."""


SUPPORTED_EXTENSIONS = (".csv", ".xlsx")
MAX_XLSX_ROWS = 25_000
MAX_XLSX_COLS = 100


def read_uploaded_dataset(
    filename: str,
    raw_bytes: bytes,
    sheet_name: Optional[str] = None,
) -> Tuple[pd.DataFrame, List[str], Optional[str]]:
    lower = filename.lower().strip()
    if not lower.endswith(SUPPORTED_EXTENSIONS):
        raise FileIngestionError(
            "Unsupported file type. Please upload a .csv or .xlsx file."
        )

    if not raw_bytes or len(raw_bytes) == 0:
        raise FileIngestionError("Uploaded file is empty (0 bytes).")

    if lower.endswith(".csv"):
        df = _read_csv_bytes(raw_bytes)
        return df, [], None

    return _read_xlsx_bytes(raw_bytes, sheet_name=sheet_name)


def _read_csv_bytes(raw_bytes: bytes) -> pd.DataFrame:
    encodings = ["utf-8-sig", "utf-8", "cp1252", "latin-1"]
    last_err: Optional[Exception] = None
    for enc in encodings:
        try:
            text = raw_bytes.decode(enc)
            if not text.strip():
                raise FileIngestionError("CSV file contains no data.")
            df = pd.read_csv(io.StringIO(text))
            df.columns = [str(c).strip() for c in df.columns]
            if df.empty or len(df.columns) == 0:
                raise FileIngestionError("CSV file contains headers only or zero rows.")
            return df
        except FileIngestionError:
            raise
        except Exception as exc:
            last_err = exc
            continue
    raise FileIngestionError(f"Could not parse CSV file: {last_err}")


def _read_xlsx_bytes(
    raw_bytes: bytes,
    sheet_name: Optional[str] = None,
) -> Tuple[pd.DataFrame, List[str], Optional[str]]:
    try:
        # read_only + data_only ensures cached cell values only, never executing macros/formulas
        wb = openpyxl.load_workbook(io.BytesIO(raw_bytes), read_only=True, data_only=True)
    except Exception as exc:
        raise FileIngestionError(f"Invalid or corrupted .xlsx workbook: {exc}") from exc

    try:
        sheets = list(wb.sheetnames)
        if not sheets:
            raise FileIngestionError("Excel workbook contains no worksheets.")

        target_sheet = sheet_name
        if target_sheet and target_sheet not in sheets:
            raise FileIngestionError(f"Worksheet '{target_sheet}' not found in workbook.")

        if not target_sheet:
            # Default to first non-empty worksheet
            for candidate in sheets:
                ws_check = wb[candidate]
                has_rows = any(any(cell is not None for cell in row) for row in ws_check.iter_rows(max_row=5, values_only=True))
                if has_rows:
                    target_sheet = candidate
                    break
            if not target_sheet:
                target_sheet = sheets[0]

        ws = wb[target_sheet]
        rows: List[Tuple] = []
        for idx, row in enumerate(
            ws.iter_rows(max_row=MAX_XLSX_ROWS + 1, max_col=MAX_XLSX_COLS + 1, values_only=True),
            start=1,
        ):
            if row and len(row) > MAX_XLSX_COLS and any(c is not None and str(c).strip() != "" for c in row[MAX_XLSX_COLS:]):
                raise FileIngestionError(
                    f"Worksheet '{target_sheet}' exceeds the maximum column limit ({MAX_XLSX_COLS} columns)."
                )
            if idx > MAX_XLSX_ROWS and row and any(c is not None and str(c).strip() != "" for c in row):
                raise FileIngestionError(
                    f"Worksheet '{target_sheet}' exceeds the maximum row limit ({MAX_XLSX_ROWS:,} rows)."
                )
            rows.append(row[:MAX_XLSX_COLS])
    finally:
        wb.close()

    # Strip trailing completely empty rows
    non_empty_rows = [r for r in rows if r and any(cell is not None and str(cell).strip() != "" for cell in r)]
    if len(non_empty_rows) < 2:
        raise FileIngestionError(
            f"Worksheet '{target_sheet}' has insufficient data (requires header row + at least 1 data row)."
        )

    raw_headers = non_empty_rows[0]
    headers: List[str] = []
    seen = set()
    for idx, h in enumerate(raw_headers):
        name = str(h).strip() if h is not None and str(h).strip() else f"column_{idx + 1}"
        base = name
        suffix = 2
        while name in seen:
            name = f"{base}_{suffix}"
            suffix += 1
        seen.add(name)
        headers.append(name)

    data_rows = []
    for r in non_empty_rows[1:]:
        row_list = list(r[: len(headers)])
        if len(row_list) < len(headers):
            row_list.extend([None] * (len(headers) - len(row_list)))
        data_rows.append(row_list)

    df = pd.DataFrame(data_rows, columns=headers)
    if df.empty:
        raise FileIngestionError(f"Worksheet '{target_sheet}' contains zero data rows.")
    return df, sheets, target_sheet
