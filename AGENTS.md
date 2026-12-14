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

## Permanent versioning rules

- Use `MAJOR.MINOR.PATCH` for application releases: PATCH for fixes and compatible improvements, MINOR for new compatible features, and MAJOR for breaking changes.
- The application and main documentation release versions must match at release. Synchronize `package.json`, the project version fields in `package-lock.json`, the displayed application version, the README, and the main documentation entry point and index.
- Documentation-only changes increment Documentation Revision (e.g. `Rev.01` → `Rev.02`), not the application or main documentation release version. Start at `Rev.01` for a new application release.
- Keep independent per-file versions in the file registry and documentation index. Preserve historical changelog entries and their versions.

## Permanent owner-confirmed JHCIS rules

- The outer warehouse can receive drugs directly. Its receiving, issuing, and document-numbering workflows are independent of main-warehouse withdrawals. A receipt without a main-warehouse issue header can be legitimate; overlapping numbers across workflows are not inherently errors.
- Preserve `outno`, `runno`, `receiveno`, existing scopes, `MAX + 1` allocation, and existing locks. The owner explicitly rejected skipping numbers already used as receipt references. Do not implement or recommend that allocator as an open option.
- The #28 finding is ambiguous receipt matching, not incorrect numbering. v1.10.1 Phases 1–3 approve the shared full-document resolver for History, withdrawal deletion, and lot correction, respectively, under the existing locks. Lot correction's PCU named lock does not make the two updates atomic against JHCIS Desktop. Do not renumber, relink, delete, or otherwise repair historical records on the basis of an equal reference or a missing issue header.
- Before investigating or changing a JHCIS workflow, reuse the verified findings in `PROJECT_DOCUMENTATION/04-JHCIS-DATABASE.md`, the workflow notes, and the existing test evidence. Distinguish owner-confirmed business rules from observed DB semantics and hypotheses. Repeat verification only for a new question or changed conditions and with authorization; never access `192.168.1.199`.
- Reuse the Phase 4 test inventory and cleanup evidence in `PROJECT_DOCUMENTATION/05-OPERATIONS-SECURITY-TESTING.md`. DEV mutation approval and the backup waiver are specific to that run. Cleanup hashes are not a backup or proof of recoverability. Exclude credentials, patient data, dumps, audit logs and test journals from release changes. Do not commit or push without owner approval.
