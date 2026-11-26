"""The 2 tools of the SQL agent.

    lookup_term   what a business word means in SQL   (the glossary below)
    try_query     runs a query and shows the first rows, if the guardrails pass

The LLM reads each tool's docstring to decide when to use it.
runtime.context["role"] is the logged-in staff role. The LLM cannot change it.
"""

import sqlite3

import sqlglot
from langchain.tools import tool, ToolRuntime
from sqlglot import exp

import database

# Which tables each role may query. Personal data (the customers table) is in no list.
ROLE_TABLES = {
    "claims_manager": ["policies", "claims", "payments"],
    "call_centre": ["claims"],
}

# What our business words mean. Agreed once, so every answer counts the same way.
GLOSSARY = {
    "paid": "Money we actually paid out: SUM(payments.amount_paid). Not claims.amount_claimed.",
    "rejection rate": "Rejected claims / decided claims (approved + rejected) * 100.0. Leave pending claims out.",
    "approval rate": "Approved claims / decided claims (approved + rejected) * 100.0. Leave pending claims out.",
    "garage": "The provider on a Motor claim. claims.provider also holds hospitals, so keep policies.product = 'Motor'.",
    "hospital": "The provider on a Health claim. Keep policies.product = 'Health'.",
    "last month": "The previous calendar month, not the last 30 days.",
    "this year": "From 1 January of the current year until today.",
    "days to decide": "julianday(decided_date) - julianday(claim_date), for decided claims only.",
}


# ---------- guardrails: the same checks for the agent's test queries and the final query

# Returns the reason to refuse, or None if the query is allowed
def check_guardrails(sql, role):
    try:
        queries = sqlglot.parse(sql, read="sqlite")
    except sqlglot.errors.ParseError:
        return "Refused: this is not valid SQL."
    if len(queries) != 1:
        return "Refused: only one query at a time."
    if not isinstance(queries[0], exp.Query):
        return "Refused: only SELECT queries. Data cannot be changed or deleted."
    if queries[0].find(exp.CTE):
        return "Refused: keep the SQL simple, without WITH. Use a JOIN or a subquery instead."

    tables = {table.name for table in queries[0].find_all(exp.Table)}
    hidden = tables - set(ROLE_TABLES[role])
    if hidden:
        return f"Refused: this role cannot see the table(s) {', '.join(sorted(hidden))}."
    return None


# ---------- the tools

@tool
def lookup_term(term: str) -> str:
    """Look up what a business word means at ClaimSense, e.g. 'paid', 'rejection rate', 'garage', 'last month'.

    Call it for every business word in the question BEFORE writing SQL.
    Our meanings are often different from the usual ones.
    """
    for word, meaning in GLOSSARY.items():
        if word in term.lower():
            return f"{word}: {meaning}"
    return "Not in the glossary. Use the plain meaning."


@tool
def try_query(sql: str, runtime: ToolRuntime) -> str:
    """Run a SELECT query and see the first 10 rows, or the error to fix.

    Use it to look at the data (e.g. SELECT DISTINCT provider FROM claims) and to test your query.
    """
    # 1. Guardrails: stop here if the query is not allowed
    refusal = check_guardrails(sql, runtime.context["role"])
    if refusal:
        return refusal

    # 2. Run it read-only. An error goes back to the agent so it can fix the query
    try:
        columns, rows = database.run_query(sql, limit=10)
    except sqlite3.Error as error:
        return f"Error: {error}"

    # 3. The rows as plain text, one line per row
    return "\n".join([" | ".join(columns)] + [" | ".join(map(str, row)) for row in rows])
