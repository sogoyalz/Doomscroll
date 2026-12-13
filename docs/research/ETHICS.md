# Research ethics and data handling

This is not legal or IRB advice. Decisions about exemption belong to the Texas Tech University Human Research Protection Program (HRPP/IRB) and a supervising faculty member, not to the project.

- **Self-observation.** Analyzing only your own feed may not meet the federal definition of human-subjects research. TTU's pages don't address it explicitly, so **ask the HRPP office before publishing** results.
- **Other people.** Any study using other people's data (a beta that sends back exports, interviews about their feeds, a second annotator seeing your history) needs **TTU IRB review before recruiting**, with an eligible faculty PI and human-subjects training (TTU OP 74.09, https://www.depts.ttu.edu/opmanual/OP74.09.php; TTU IRB Manual 2025–26, https://www.depts.ttu.edu/research/responsible-research/irb/). Students cannot self-exempt.
- **Third-party content.** Captions and creator handles belong to other people. Analysis outputs are aggregates only (`research/analyze.py` writes no captions, handles or reel IDs). Share raw exports with nobody.
- **Second annotator.** Prefer a synthetic or public-caption set for training annotators. Sharing your real export with another person is disclosure of your viewing history: decide it deliberately, and keep it minimal (text only, no handles or timestamps).
- **Storage.** Keep raw exports on an encrypted disk, outside the repository (`research/raw/` is ignored). Delete them when the study ends.
- **Consent design for any future cohort:** adults only, an information page in the extension, opt-in aggregate-only donation, withdrawal and deletion at any time, interventions off during measurement, no automatic upload (the extension has no network path).
- **Claims.** Observational data from one desktop browser can't establish what Instagram's algorithm intends or causes, or any effect on mental health. Use "the observed feed showed…", never "the algorithm pushed…".
