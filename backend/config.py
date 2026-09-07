"""Central configuration. Loads .env once and exposes typed settings.

Import `settings` from here everywhere so environment values resolve the same
way and load_dotenv timing is never an issue.
"""
from pathlib import Path
import os

from dotenv import load_dotenv

ROOT_DIR = Path(__file__).parent
load_dotenv(ROOT_DIR / ".env")


class Settings:
    # Database
    mongo_url: str = os.environ["MONGO_URL"]
    db_name: str = os.environ["DB_NAME"]

    # JWT
    jwt_secret: str = os.environ["JWT_SECRET"]
    jwt_issuer: str = os.environ.get("JWT_ISSUER", "sage-api")
    jwt_audience: str = os.environ.get("JWT_AUDIENCE", "sage-clients")
    access_token_minutes: int = int(os.environ.get("ACCESS_TOKEN_MINUTES", "20160"))
    reset_token_minutes: int = int(os.environ.get("RESET_TOKEN_MINUTES", "30"))

    # Seed super admin
    super_admin_email: str = os.environ.get("SUPER_ADMIN_EMAIL", "admin@sage.app").strip().lower()
    super_admin_password: str = os.environ.get("SUPER_ADMIN_PASSWORD", "SageAdmin2026!")

    # URLs
    web_app_url: str = os.environ.get("WEB_APP_URL", "")

    # Gemini
    gemini_api_key: str = os.environ.get("GEMINI_API_KEY", "").strip()

    # Emergent managed Object Storage
    emergent_llm_key: str = os.environ.get("EMERGENT_LLM_KEY", "").strip()
    integration_proxy_url: str = (os.environ.get("INTEGRATION_PROXY_URL") or "").strip()


settings = Settings()
