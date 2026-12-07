# Changelog

## Unreleased

- Give the assistant documents: use the paperclip in the assistant (or drag and drop / paste) to attach PDFs, Word files and text files such as an insurance policy, a manual or a contact sheet. It reads them and puts what is useful into your plan. Text is extracted on your device; scanned PDFs need to be sent as photos.
- Settings now has everything plan-wide in one place: the self-sufficiency goal (days), cash goal, monthly spending, currency (previously only set in the setup wizard), household profile, generator and PACE communication plan. The goal on the dashboard links straight to it.
- The assistant can now search the web and read public pages. It cannot reach your local network (home devices, Home Assistant itself, routers): addresses are checked as they are connected to, including after redirects. Turn it off under Settings → Assistant → Internet access.

## 1.1.0

- Take photos of what you have and the assistant identifies it: use the camera button in the assistant or **Scan photo** on Supplies. It counts items, reads expiry dates it can see, updates your inventory (adding to existing items instead of duplicating) and suggests what is missing or needs attention. Every change can be undone.
- Photos are resized on your device before upload (which also removes location data) and kept in the local database with the chat.
- New **Photo model** setting under Settings → Assistant; on Automatic it uses a DeepSeek model that can read images.

## 1.0.1

- DeepSeek sign-in can now be started from Home Assistant and other devices; the button was disabled away from localhost. Paste the 127.0.0.1 address DeepSeek sends you to, or just its `?code=…&state=…` part.
- Sign-in requests send the same client headers as DeepSeek Harness.

## 1.0.0

- First Home Assistant release: opens in the sidebar (ingress), database stored in the app's config folder and included in backups.
- DeepSeek sign-in works from any device: paste the callback address when the app isn't opened on the server itself.
