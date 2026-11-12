# Framespec stdio tools

Run `node packages/mcp/src/server.ts --workspace <existing-directory>` from the checkout.
Omitting `--workspace` uses the working directory. Configuration errors exit with status 2;
the server writes only newline-delimited JSON-RPC responses to stdout.

`initialize`, `tools/list`, `tools/call` and `ping` are supported. Tool calls run in receipt
order, including calls still pending at EOF. Notifications receive no response and never
edit a design. Each successful tool result is one text item containing compact JSON;
refusals use `isError: true` and name the argument, fault and fix. Frames over 4 MiB are
discarded through the next newline and receive an invalid-request error with a null id.
An unterminated last frame is processed at EOF; blank lines are ignored.

Create with `design_new`, then call `frame_set`, `panels_set`, `design_score` and
`design_export`. All edits return the judge's score summary. A low score is a valid
result: the design remains available for inspection, editing and export. Structural
figures are preliminary; nothing is certified.

Only the canonical spec is stored in `designs/<id>/state.json`. Reads rebuild the
document through the registry. Generated names use the smallest unused `design-N`
starting at 1. A supplied spec keeps its id unless `name` overrides it; `profile`
overrides the spec profile. Existing names require `replace: true`. An omitted design
selects the only stored design, otherwise the refusal lists available names.

Exports use the registry's json, schedule, dxf and svg implementations, writing to
`designs/<id>/exports/<out>/`, with `out` defaulting to `latest`. Writing the same format
again replaces its files; other formats in that folder remain available. Returned paths,
byte counts and SHA-256 digests describe exactly the files written by that call.
Linked and special paths within the workspace, including multiply linked files, are refused.

`design_describe` pages use a dimensionless zero-based `offset` and a `limit` of 1–40
(default 20). Large rows can shorten a page to retain the 8192-byte result budget;
continue with `next_offset` until it is null. Offsets beyond the end return an empty page.
Arguments outside the published schema, including nested unknown fields, are refused.
