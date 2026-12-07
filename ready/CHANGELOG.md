# Changelog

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
