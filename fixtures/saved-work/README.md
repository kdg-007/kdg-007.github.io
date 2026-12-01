# Saved-work fixtures

Each dated folder holds files saved by that day's versions of ThinkIt, TravelIt and LiveIt (synthetic content only):
the same payloads the apps hand to KeepIt and OneDrive. `partners/connected/saved-work-survives.browser.mjs`
opens every folder with the current code and requires all of the saved content to come back, both straight
after opening and after a reload from the device's storage.

Never edit or delete a dated folder: it stands for work people already have. When a release changes a file
format, add a new dated folder captured from that release and keep the old ones; the new code must keep
opening all of them.

`contract.json` lists the browser databases and stores the apps keep their work in, and storage key names the shipped code must still use. A release may add
databases, stores or versions, but never rename, remove or downgrade them (that would strand saved work).
