"""Public legal pages (Privacy Policy) for New Sage AI.

Served as a standalone, self-contained HTML page so the URL can be submitted to
the Apple App Store / Google Play as the app's public privacy policy link, and
also opened in-app from Settings.
"""
from fastapi import APIRouter
from fastapi.responses import HTMLResponse

router = APIRouter(tags=["legal"])

APP_NAME = "New Sage AI"
LAST_UPDATED = "September 14, 2026"
CONTACT_EMAIL = "privacy@newsage.ai"

_PRIVACY_HTML = """<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>Privacy Policy · {app_name}</title>
<style>
  :root {{ color-scheme: light dark; }}
  * {{ box-sizing: border-box; }}
  body {{
    margin: 0;
    font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
    line-height: 1.65;
    color: #1a1a1a;
    background: #f6f7f9;
    -webkit-font-smoothing: antialiased;
  }}
  .wrap {{ max-width: 820px; margin: 0 auto; padding: 32px 20px 80px; }}
  header {{
    background: linear-gradient(135deg, #6D5AE6 0%, #8B7BF0 100%);
    color: #fff;
    border-radius: 18px;
    padding: 32px 28px;
    margin-bottom: 28px;
    box-shadow: 0 10px 30px rgba(109,90,230,0.25);
  }}
  header h1 {{ margin: 0 0 6px; font-size: 26px; }}
  header p {{ margin: 0; opacity: 0.92; font-size: 14px; }}
  .card {{
    background: #fff;
    border-radius: 16px;
    padding: 26px 28px;
    box-shadow: 0 1px 3px rgba(0,0,0,0.06);
    border: 1px solid #ecedf1;
  }}
  h2 {{ font-size: 19px; margin: 30px 0 10px; color: #2a2350; }}
  h2:first-child {{ margin-top: 0; }}
  h3 {{ font-size: 15px; margin: 18px 0 6px; color: #4a4470; }}
  p, li {{ font-size: 15px; color: #3a3a42; }}
  ul {{ padding-left: 22px; }}
  li {{ margin-bottom: 6px; }}
  a {{ color: #6D5AE6; }}
  .muted {{ color: #8a8a94; font-size: 13px; }}
  hr {{ border: none; border-top: 1px solid #ecedf1; margin: 26px 0; }}
  footer {{ text-align: center; margin-top: 26px; }}
  @media (prefers-color-scheme: dark) {{
    body {{ background: #0F1012; color: #e9e9ee; }}
    .card {{ background: #17181c; border-color: #26272e; }}
    h2 {{ color: #c9c2ff; }}
    h3 {{ color: #b3adde; }}
    p, li {{ color: #c7c7d1; }}
    .muted {{ color: #7c7c88; }}
    hr {{ border-top-color: #26272e; }}
  }}
</style>
</head>
<body>
  <div class="wrap">
    <header>
      <h1>Privacy Policy</h1>
      <p>{app_name} &middot; Last updated {last_updated}</p>
    </header>
    <div class="card">
      <p>Welcome to <strong>{app_name}</strong> ("we", "us", "our"). {app_name} is a
      personal AI assistant that helps you capture and organize tasks, events, reminders,
      notes, meetings, and documents using your voice and text. This Privacy Policy explains
      what information we collect, how we use it, and the choices you have. By using
      {app_name}, you agree to the practices described below.</p>

      <h2>1. Information We Collect</h2>
      <h3>Information you provide</h3>
      <ul>
        <li><strong>Account details:</strong> name, email address, and (optionally) phone number when you sign up.</li>
        <li><strong>Content you create:</strong> tasks, events, reminders, notes, projects, contacts, and shared items.</li>
        <li><strong>Voice recordings &amp; transcripts:</strong> audio you record for commands or meetings, and the text transcriptions produced from it.</li>
        <li><strong>Documents &amp; images:</strong> files, photos, and scanned documents you add or attach.</li>
      </ul>
      <h3>Information collected automatically</h3>
      <ul>
        <li><strong>Usage &amp; device data:</strong> app interactions, device type, operating system, and diagnostic logs used to keep the service reliable.</li>
        <li><strong>Push tokens:</strong> a device token used only to deliver notifications you have enabled.</li>
      </ul>

      <h2>2. How We Use Your Information</h2>
      <ul>
        <li>Provide the core features: creating, organizing, and reminding you of your items.</li>
        <li>Convert your voice to text and generate AI-assisted suggestions, summaries, and briefings.</li>
        <li>Send notifications and reminders you have enabled.</li>
        <li>Enable sharing and "Sage Friends" collaboration when you choose to share an item.</li>
        <li>Maintain security, prevent abuse, and improve the reliability of the service.</li>
      </ul>

      <h2>3. AI Processing</h2>
      <p>To power features such as transcription, smart suggestions, summaries, and daily
      briefings, relevant content (for example, the text of a note or the audio of a
      recording) may be sent securely to trusted AI processing providers. This content is
      used only to generate results for you and is not used to train third-party models
      without your consent.</p>

      <h2>4. Sharing of Information</h2>
      <p>We do not sell your personal information. We share data only in these limited cases:</p>
      <ul>
        <li><strong>At your direction:</strong> when you share a task, event, or invite with another person.</li>
        <li><strong>Service providers:</strong> infrastructure, storage, AI, and push-notification providers that process data on our behalf under confidentiality obligations.</li>
        <li><strong>Legal reasons:</strong> when required by law or to protect the rights and safety of users.</li>
      </ul>

      <h2>5. Data Retention</h2>
      <p>We keep your account content for as long as your account is active. Certain items,
      such as uploaded documents and meeting recordings, may be automatically deleted after
      a limited retention window (for example, 30 days) unless you choose to keep them. You
      can delete individual items at any time, or request full account deletion.</p>

      <h2>6. Your Rights &amp; Choices</h2>
      <ul>
        <li><strong>Access &amp; export:</strong> export your data from within the app (Settings &rarr; Privacy &amp; Data).</li>
        <li><strong>Deletion:</strong> delete individual items or permanently deactivate your account.</li>
        <li><strong>Permissions:</strong> control microphone, camera, notifications, and contacts access from your device settings.</li>
      </ul>

      <h2>7. Security</h2>
      <p>We use industry-standard measures, including encryption in transit and access
      controls, to protect your information. No method of transmission or storage is
      completely secure, but we work continuously to safeguard your data.</p>

      <h2>8. Children's Privacy</h2>
      <p>{app_name} is not directed to children under 13 (or the minimum age required in
      your jurisdiction). We do not knowingly collect personal information from children.</p>

      <h2>9. Changes to This Policy</h2>
      <p>We may update this Privacy Policy from time to time. Material changes will be
      reflected here with a revised "Last updated" date.</p>

      <h2>10. Contact Us</h2>
      <p>If you have questions about this Privacy Policy or your data, contact us at
      <a href="mailto:{contact_email}">{contact_email}</a>.</p>

      <hr />
      <p class="muted">This Privacy Policy applies to the {app_name} mobile application and related services.</p>
    </div>
    <footer>
      <p class="muted">&copy; 2026 {app_name}. All rights reserved.</p>
    </footer>
  </div>
</body>
</html>"""


def _render() -> str:
    return _PRIVACY_HTML.format(
        app_name=APP_NAME,
        last_updated=LAST_UPDATED,
        contact_email=CONTACT_EMAIL,
    )


@router.get("/privacy", response_class=HTMLResponse)
async def privacy_policy():
    return HTMLResponse(content=_render())


@router.get("/privacy-policy", response_class=HTMLResponse)
async def privacy_policy_alias():
    return HTMLResponse(content=_render())
