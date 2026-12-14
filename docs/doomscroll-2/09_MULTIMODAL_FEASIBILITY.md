# Multimodal feasibility (research only; nothing implemented)

| Signal                                                              | How it could be read             | Why not in the default product                                                                         |
| ------------------------------------------------------------------- | -------------------------------- | ------------------------------------------------------------------------------------------------------ |
| On-screen text (OCR)                                                | Capture video frames             | Requires frame capture; frames are personal data; tab capture needs extra permissions and user gesture |
| Speech (ASR)                                                        | Capture tab audio                | Same, plus microphone-like sensitivity                                                                 |
| Visual topic (image-text model)                                     | Frame capture + 100 MB+ model    | Same, plus package size                                                                                |
| Alt text / accessibility labels Instagram already places in the DOM | Read from the page like captions | Feasible and privacy-neutral; needs a live markup study first (16)                                     |

Decision: no tab, screen, microphone, audio or video capture; no media recording by default.
If ever offered, it must be an explicit, per-session opt-in with nothing persisted except derived
labels, and it would need a separate store disclosure.
