# n8n-nodes-markmesh

An [n8n](https://n8n.io) community node for [MarkMesh](https://markmesh.com) —
trademark search, monitoring and portfolio data across 30+ registers, with
provenance on every record.

## Why this node exists

n8n is the first connector in the automation track, chosen because it has no
gatekeeper: we can publish a community node without waiting on anyone's review
queue. That makes it the right place to prove the webhook trigger contract
before it goes into Microsoft's certification.

## Nodes

### MarkMesh Trigger

Starts a workflow when a watched trademark filing changes — registered,
abandoned, opposed, renewed, a deadline created or missed, and so on.

On activation the node registers a webhook endpoint on your MarkMesh
organisation and stores the signing secret. On deactivation it deletes the
endpoint again, so an org does not accumulate dead endpoints.

Every delivery is verified: HMAC-SHA256 over the raw body, constant-time
compare, and a five-minute timestamp window so a captured request cannot be
replayed later. **A delivery that fails verification does not start the
workflow** — it is answered with a 401.

> **MarkMesh only sends events for filings your organisation is watching.**
>
> This is the single most likely reason a new trigger never fires, and it looks
> identical to a broken integration. Start a watch with the MarkMesh node's
> **Watch → Start** operation (or from the Watches page in MarkMesh) for any
> filing whose changes should reach the workflow.

### MarkMesh

| Resource | Operations |
|---|---|
| Search | Search registers by mark text, across one or more offices |
| Trademark | Get, Get Many |
| Filing | Get, Get Many |
| Watch | Start, Get Many, Delete |

Search results carry `_meta` with the per-office outcome — which offices
answered, which failed, which timed out. Check it: a workflow that cannot see
that half the offices timed out will treat a partial result set as a complete
one.

Every record carries a `provenance` envelope — which office it came from, when
it was last reconciled, and a citation URL where one resolves to that specific
record. That is what makes an automated decision defensible after the fact.

## Credentials

Create an API key under **Developers** in MarkMesh, then add a **MarkMesh API**
credential with it.

- `mm_live_*` keys act on your live workspace
- `mm_test_*` keys act on your sandbox

The key determines the workspace. There is nothing else to configure, and no
organisation ID to look up.

Note that **sandbox organisations do not deliver webhooks.** The event is
recorded in the MarkMesh delivery ledger as skipped rather than sent, so it is
visible — but a trigger on a sandbox key will not fire. Build against a live
key, or expect to test the action node only.

## Installation

### From the n8n UI (self-hosted)

**Settings → Community Nodes → Install**, then enter `n8n-nodes-markmesh`.

### Manually

```bash
cd ~/.n8n
npm install n8n-nodes-markmesh
```

Restart n8n afterwards.

## Development

```bash
npm install
npm run build     # tsc + copy icons into dist/
npm run lint      # n8n's community-node rules — the submission checklist
npm run format
```

To try it against a local n8n:

```bash
npm run build
npm link
cd ~/.n8n && npm link n8n-nodes-markmesh
```

The trigger cannot be tested against `http://localhost` — MarkMesh validates
that a destination is publicly reachable and refuses private, loopback and
link-local addresses. Use a tunnel (`n8n start --tunnel`) or a deployed
instance.

## Publishing

Not published yet. Before the first `npm publish`:

1. Decide where the source lives. It currently sits inside the (private)
   `mark_mesh` repo under `integrations/`; npm and n8n's verification both
   expect a public repository, so it likely needs to move to its own — the
   `repository.url` in `package.json` already points at where that would be.
2. `npm run build && npm run lint` must be clean (`prepublishOnly` enforces
   this).
3. Publish as `n8n-nodes-markmesh` with the `n8n-community-node-package`
   keyword, which is what makes n8n's registry pick it up.
4. Optionally submit for **verification** so it appears in n8n's in-app node
   panel rather than install-by-name only.

## Contract notes

- The API is JSON:API (`application/vnd.api+json`); this node flattens
  responses so expressions read `$json.status`, not
  `$json.data.attributes.status`.
- The webhook signature scheme matches Stripe's v1 format
  (`t=<unix>,v1=<hex>`), signed over `"<timestamp>.<raw body>"`. If you have
  verified a Stripe webhook, you have verified this one.
- Full webhook documentation lives with the MarkMesh API docs.

## License

MIT
