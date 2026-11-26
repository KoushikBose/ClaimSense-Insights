"""The ClaimSense database: how it is created, what the LLM is told about it, and how a query runs.

customers   who the customers are     (personal data: no role may query it)
policies    one row per policy        (Motor, Home or Health)
claims      one row per claim
payments    one row per payout        (approved claims only)

python database.py   creates insights.db from sample_data.sql (the tables and all the rows)
"""

import sqlite3
from pathlib import Path

FOLDER = Path(__file__).parent
DB = FOLDER / "insights.db"


# Creates a fresh insights.db and runs sample_data.sql in it
def create_database():
    DB.unlink(missing_ok=True)
    with sqlite3.connect(DB) as db:
        db.executescript((FOLDER / "sample_data.sql").read_text(encoding="utf-8"))


# ---------- what the LLM is told about each table (load_schema sends only the role's tables)
# There is no entry for the customers table: the LLM is never told it exists.

SCHEMA = {

"policies": """
Table policies: one row per policy
    policy_number    TEXT
    customer_id      TEXT
    product          TEXT      'Motor', 'Home' or 'Health'
    city             TEXT
    sum_insured      INTEGER   rupees
    premium          INTEGER   rupees a year
    start_date       TEXT      YYYY-MM-DD
""",

"claims": """
Table claims: one row per claim
    claim_number     TEXT
    policy_number    TEXT
    claim_date       TEXT      YYYY-MM-DD
    loss_type        TEXT
    provider         TEXT      garage for Motor, hospital for Health, empty for Home
    amount_claimed   INTEGER   rupees
    status           TEXT      'approved', 'rejected' or 'pending'
    decided_date     TEXT      YYYY-MM-DD, empty while pending
""",

"payments": """
Table payments: one row per payout on an approved claim
    payment_id       TEXT
    claim_number     TEXT
    amount_paid      INTEGER   rupees
    paid_date        TEXT      YYYY-MM-DD
""",

}


# ---------- the only way a query runs

def run_query(sql, limit=100):
    """Runs one query on a READ-ONLY connection. Returns (columns, first `limit` rows)."""
    db = sqlite3.connect(f"file:{DB}?mode=ro", uri=True)    # even a missed DELETE cannot change anything
    try:
        cursor = db.execute(sql)
        return [column[0] for column in cursor.description], cursor.fetchmany(limit)
    finally:
        db.close()


if __name__ == "__main__":
    create_database()
    for table in ["customers", "policies", "claims", "payments"]:
        print(table, run_query(f"SELECT COUNT(*) FROM {table}")[1][0][0])
