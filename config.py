"""Settings: our LLM gateway and the two LLMs that use it.

The code names a job ("sql-agent", "explainer"). The gateway decides which model does that job.
To change a model, change one line in the gateway below. Nothing else changes.
"""

import os
import warnings
from pathlib import Path

from dotenv import load_dotenv
from langchain_litellm import ChatLiteLLMRouter
from litellm import Router

FOLDER = Path(__file__).parent
load_dotenv(FOLDER.parent / ".env")                       # the same .env as the Returns Agent (GROQ_API_KEY)
load_dotenv(FOLDER / ".env", override=True)               # optional: a .env in this folder wins
os.environ["LANGSMITH_PROJECT"] = "claims-insights"       # traces go to their own LangSmith project
warnings.filterwarnings("ignore", message="Pydantic serializer warnings")  # hides a harmless warning

# The LLM gateway: job names -> real models, and a backup if a model fails
gateway = Router(
    model_list=[
        {"model_name": "sql-agent", "litellm_params": {"model": "groq/openai/gpt-oss-120b"}},   # big model: writes SQL
        {"model_name": "explainer", "litellm_params": {"model": "groq/openai/gpt-oss-20b"}},    # small model: wording
    ],
    fallbacks=[{"sql-agent": ["explainer"]}, {"explainer": ["sql-agent"]}],   # if one fails, use the other
)

# The two LLMs. Each one only names its job.
agent_llm = ChatLiteLLMRouter(router=gateway, model_name="sql-agent")        # step 2: the SQL agent
explainer_llm = ChatLiteLLMRouter(router=gateway, model_name="explainer")    # step 5: rows -> answer
