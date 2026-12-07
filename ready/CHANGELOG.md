# Changelog

## 1.0.1

- DeepSeek sign-in can now be started from Home Assistant and other devices; the button was disabled away from localhost. Paste the 127.0.0.1 address DeepSeek sends you to, or just its `?code=…&state=…` part.
- Sign-in requests send the same client headers as DeepSeek Harness.

## 1.0.0

- First Home Assistant release: opens in the sidebar (ingress), database stored in the app's config folder and included in backups.
- DeepSeek sign-in works from any device: paste the callback address when the app isn't opened on the server itself.
