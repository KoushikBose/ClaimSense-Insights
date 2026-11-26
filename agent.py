"""The SQL agent = LLM + tools + prompt + a limit on the loop."""

from datetime import date

from langchain.agents import create_agent
from langchain.agents.middleware import ToolCallLimitMiddleware

from config import agent_llm
from prompts import SQL_AGENT
from tools import lookup_term, try_query


# Builds the SQL agent. `schema` = the tables this role may use, so the prompt changes per role.
def build_agent(schema):
    return create_agent(
        model=agent_llm,                                                     # the LLM (see config.py)
        tools=[lookup_term, try_query],
        system_prompt=SQL_AGENT.format(today=date.today(), schema=schema),
        middleware=[ToolCallLimitMiddleware(run_limit=8)],                   # at most 8 tool calls
    )
