import os

# Optionally load environment variables from .env file if python-dotenv is installed
try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:
    pass

# OpenAI API Key can be obtained from https://platform.openai.com/api-keys
# Used for accessing GPT-4o for LLM calls
openai_api_key = os.getenv("OPENAI_API_KEY", "your_openai_api_key_here")

# Jina Reader API Key can be obtained from https://jina.ai/reader/
# Used for accessing html plain text of web pages
jina_api_key = os.getenv("JINA_API_KEY", "your_jina_api_key_here")

# Google Cloud API Key can be obtained from https://console.cloud.google.com/apis/credentials
# Used for accessing Google Search API
# Note: The search engine ID is required for Google Search API
google_cloud_API_key = os.getenv("GOOGLE_CLOUD_API_KEY", "your_google_cloud_API_key_here")

# Search Engine ID can be obtained from https://programmablesearchengine.google.com/controlpanel/all
search_engine_ID = os.getenv("GOOGLE_SEARCH_ENGINE_ID", "your_search_engine_ID_here")

# LLM backend. Defaults reproduce the original paper setup (OpenAI GPT-4o).
# To use another OpenAI-compatible server (e.g. Ollama), set for example:
#   LLM_BASE_URL=http://localhost:11434/v1  LLM_MODEL=gemma3:12b  LLM_API_KEY=ollama
llm_base_url = os.getenv("LLM_BASE_URL") or None  # None -> https://api.openai.com/v1
llm_model = os.getenv("LLM_MODEL", "gpt-4o")
llm_api_key = os.getenv("LLM_API_KEY") or openai_api_key

# Path to the Puppeteer screenshot script (original code expects crawler_proj/crawler.js)
crawler_script = os.getenv("CRAWLER_SCRIPT", "crawler_proj/crawler.js")

# HTTP User-Agent header that mimics a Chrome browser on Windows 10. 
http_request_header = {
    'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/58.0.3029.110 Safari/537.3'
}

