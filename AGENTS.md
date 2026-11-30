# Project maintenance rules

These rules apply to the entire `C:\laragon\www\11.-JHCIS-withdraw-JHCIS` project.

1. Read `PROJECT_DOCUMENTATION.md`, then `PROJECT_DOCUMENTATION/README.md`, before changing this project.
2. Every addition, modification, update, move, rename, or deletion of code, configuration, API behavior, database logic, tests, or project files MUST update the affected topic file under `PROJECT_DOCUMENTATION/` in the same task.
3. Increment the tracking version of every changed source/project file in `PROJECT_DOCUMENTATION/FILE-VERSIONS.md`. Runtime data, logs, and `node_modules` are excluded.
4. Update each affected document so it describes the final implementation, then increment that document's semantic version and update its version in `PROJECT_DOCUMENTATION/README.md`.
5. Add a dated entry to `PROJECT_DOCUMENTATION/CHANGELOG.md` for every change. State the change type, code-file versions, documentation versions, behavior, database/API impact, verification, and risks.
6. Keep the root `PROJECT_DOCUMENTATION.md` as a short entry point. Put detailed content in the relevant files under the `PROJECT_DOCUMENTATION/` folder and split files that grow beyond roughly 300 lines.
7. A code change is not complete until its affected documentation, source-file version registry, documentation version index, and change-log entry are complete.
8. Never place database passwords, real credentials, patient data, or other secrets in documentation, source code, tests, or change-log entries.
9. Verify JHCIS table and column behavior against the actual target schema before changing SQL that reads, writes, or deletes data.
