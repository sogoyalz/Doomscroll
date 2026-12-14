# Model research

Constraints: on-device, no network inference, store-reviewable size, no privileged actions,
captions are data and never instructions.

| Option                                                                                                           | Fit                                      | Cost                                                                    | Verdict                                              |
| ---------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------- | ---------------------------------------------------- |
| Lexicon (current default)                                                                                        | Transparent, versioned, 194 µs/reel      | 125 KB package                                                          | Keep as default                                      |
| TF-IDF + logistic regression / linear SVM / NB (`src/shared/linear-model.ts`, `scripts/train-text-baseline.mjs`) | Tiny, calibratable, explainable features | KB-scale weights                                                        | Infrastructure built; **blocked on labelled data**   |
| NLI zero-shot, DeBERTa-v3-xsmall (existing experimental build)                                                   | No training data needed                  | 73.9 MB package, offscreen document                                     | Keep experimental                                    |
| Multilingual NLI (mDeBERTa-class)                                                                                | Would address Hindi/Devanagari           | Several hundred MB                                                      | Not justified without data showing need              |
| Sentence embeddings (MiniLM-class, multilingual E5-class)                                                        | Topic similarity, few-shot prototypes    | 20–120 MB, embeddings are sensitive derived data                        | Deferred; hashed n-gram similarity used instead (08) |
| Browser-provided on-device model APIs                                                                            | No package cost                          | Availability varies by device/channel; outputs must be schema-validated | Research only; not used                              |
| OCR / speech-to-text / image-text models                                                                         | Would read on-screen text and audio      | Requires capturing media                                                | Rejected for default product (09)                    |

Any generative option, if ever investigated, must be restricted to emitting one label from a fixed
schema, validated, with no tools and with the caption delimited as untrusted data.
