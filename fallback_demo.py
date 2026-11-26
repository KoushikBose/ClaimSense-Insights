"""Shows the gateway's fallback.   Run:  python fallback_demo.py

1. Normal: the "sql-agent" job is answered by the big model.
2. We break the big model's key on purpose: the gateway quietly hands the job to the small model.
"""

import config                      # loads the Groq key
from litellm import Router

question = [{"role": "user", "content": "In one sentence, what is an insurance claim?"}]

# 1. Normal: our real gateway from config.py
reply = config.gateway.completion(model="sql-agent", messages=question)
print("1. NORMAL")
print("   answered by:", reply.model)
print("  ", reply.choices[0].message.content, "\n")

# 2. The same gateway, but the big model has a wrong key (pretend it is down)
broken_gateway = Router(
    model_list=[
        {"model_name": "sql-agent", "litellm_params": {"model": "groq/openai/gpt-oss-120b", "api_key": "wrong-key"}},
        {"model_name": "explainer", "litellm_params": {"model": "groq/openai/gpt-oss-20b"}},
    ],
    fallbacks=[{"sql-agent": ["explainer"]}],
)
reply = broken_gateway.completion(model="sql-agent", messages=question)
print("2. BIG MODEL DOWN")
print("   answered by:", reply.model)
print("  ", reply.choices[0].message.content)
