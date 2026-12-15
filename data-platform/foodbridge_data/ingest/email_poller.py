"""IMAP poller: forwards unread emails (and their stock attachments) to FoodBridge's inbound
email endpoint, for mailboxes without a webhook-capable email provider.

    IMAP_HOST, IMAP_USER, IMAP_PASSWORD, EMAIL_INBOUND_SECRET, FOODBRIDGE_URL
    python -m foodbridge_data.ingest.email_poller
"""

from __future__ import annotations

import base64
import email
import imaplib
import os
from email.utils import parseaddr

import httpx

from ..config import FOODBRIDGE_URL


def poll_once() -> int:
    box = imaplib.IMAP4_SSL(os.environ["IMAP_HOST"])
    box.login(os.environ["IMAP_USER"], os.environ["IMAP_PASSWORD"])
    box.select("INBOX")
    _, ids = box.search(None, "UNSEEN")
    sent = 0
    for msg_id in ids[0].split():
        _, data = box.fetch(msg_id, "(RFC822)")
        message = email.message_from_bytes(data[0][1])
        text, attachments = "", []
        for part in message.walk():
            if part.get_content_disposition() == "attachment":
                attachments.append({"filename": part.get_filename() or "attachment", "contentType": part.get_content_type(), "content": base64.b64encode(part.get_payload(decode=True) or b"").decode()})
            elif part.get_content_type() == "text/plain" and not text:
                text = (part.get_payload(decode=True) or b"").decode(part.get_content_charset() or "utf-8", "replace")
        response = httpx.post(
            f"{FOODBRIDGE_URL}/api/integrations/email",
            headers={"Authorization": f"Bearer {os.environ['EMAIL_INBOUND_SECRET']}"},
            json={"from": parseaddr(message.get("From", ""))[1], "subject": message.get("Subject", ""), "text": text, "attachments": attachments},
            timeout=120,
        )
        print(msg_id.decode(), response.status_code, response.text[:200])
        sent += 1
    box.logout()
    return sent


if __name__ == "__main__":
    print(f"forwarded {poll_once()} emails")
