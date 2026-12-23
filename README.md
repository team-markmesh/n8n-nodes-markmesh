<div align="center">

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="nodes/MarkMesh/markmesh.dark.svg">
  <img src="nodes/MarkMesh/markmesh.svg" alt="MarkMesh" width="72" height="72">
</picture>

# n8n-nodes-markmesh

Trademark search, monitoring and portfolio data for [n8n](https://n8n.io), powered by [MarkMesh](https://markmesh.com).

[![n8n community node](https://img.shields.io/badge/n8n-community%20node-EA4B71?logo=n8n&logoColor=white)](https://docs.n8n.io/integrations/community-nodes/)
[![npm version](https://img.shields.io/npm/v/n8n-nodes-markmesh?logo=npm&color=CB3837)](https://www.npmjs.com/package/n8n-nodes-markmesh)
[![license](https://img.shields.io/npm/l/n8n-nodes-markmesh)](LICENSE.md)

</div>

## Install

In a self-hosted n8n, open **Settings → Community Nodes → Install** and enter:

```
n8n-nodes-markmesh
```

Then confirm. n8n's
[community node installation guide](https://docs.n8n.io/integrations/community-nodes/installation/)
has the details, and the risks n8n asks you to acknowledge when installing
any community node.

**Manually**, then restart n8n:

```bash
cd ~/.n8n
npm install n8n-nodes-markmesh
```

**Docker:** bake the package into your image or mount it into `~/.n8n/nodes`
(see n8n's [manual installation guide](https://docs.n8n.io/integrations/community-nodes/installation/manual-install/)).

## What it does

Search trademark registers by name and by sound, and start a workflow the
moment a mark you're watching changes (published, registered, renewed,
abandoned, a new owner) or somebody files a new mark like a name you watch.

Every record carries **provenance**: which office it came from, when it was
last reconciled, and a citation URL where the office publishes one. That's
what makes an automated decision defensible three months later.

What you can build:

- **Renewal watch.** A filing hits `renewal_reminder`, n8n opens a task in
  your practice-management tool and posts to the team channel.
- **New marks like yours.** Somebody files a mark that looks or sounds like
  your client's: `name_watch.match` puts it in front of the responsible
  attorney, with a link to the office's record.
- **Clearance triage.** A product name arrives from a form, n8n searches it
  across your chosen registers and routes anything with a hit to a human.
- **Portfolio sync.** Mirror filings and their status into your own database
  or a spreadsheet on a schedule.

> [!IMPORTANT]
> **MarkMesh only sends events for what your workspace is watching.**
> If your trigger never fires, this is almost always why, and it looks
> exactly like a broken integration. Start a watch first with
> **MarkMesh → Watch → Start** (a filing) or **MarkMesh → Name Watch → Start**
> (new marks like a name), or on the Watches page in MarkMesh. Watches need
> the Professional plan.
>
> To tell the two apart, use **MarkMesh → Webhook Endpoint → Send Test
> Event**. It sends a delivery down the real path, so it proves the URL, the
> TLS and your signature check without a filing having to change. If the
> test arrives and real events don't, the receiver is fine and the missing
> piece is a watch.

## Example: tell the team when a mark is registered

```
MarkMesh Trigger (events: registered)
  → Slack: "{{ $json.filing.mark_text }} is registered
            at {{ $json.provenance.office }}:
            {{ $json.provenance.citation.url }}"
```

The trigger emits:

```json
{
  "id": "evt_…",
  "type": "filing.registered",
  "occurred_at": "2026-12-08T09:12:00.000000Z",
  "api_version": "…",
  "event":      { "id": "…", "type": "registered", "description": "…" },
  "filing":     { "id": "…", "mark_text": "…", "application_number": "…", "status": "…", "office": "…" },
  "trademark":  { "id": "…", "name": "…" },
  "provenance": { "office": "…", "jurisdiction": "…", "served_from": "…",
                  "fetched_at": "…", "citation": { "url": "…", "kind": "…" } },
  "delivery_id": "…"
}
```

Mind `provenance.citation.kind`:

| `kind` | Meaning |
|---|---|
| `office_record` | The URL resolves to **this** record. Safe to cite as the source. |
| `office_portal` | The office publishes no per-record page, so the link is its search. Don't present it as a citation of one mark. |
| `unavailable` | No public URL exists for that office. |

`trademark` is `null` for somebody else's mark that you only watch, so take the
name from `filing.mark_text`.

For new marks like a watched name the event is `name_watch.match`, one a day at
most for each watch, and carries no filing:

```json
{
  "id": "evt_…",
  "type": "name_watch.match",
  "occurred_at": "…",
  "api_version": "…",
  "name_watch": { "id": "…", "name": "NORDLICHT", "offices": ["EU"], "nice_classes": [30] },
  "count": 2,
  "matches": [
    { "mark_text": "…", "match": "sounds_alike", "contains_name": false, "office": "EUIPO",
      "application_number": "…", "status": "…", "nice_classes": [30], "owner_name": "…" }
  ],
  "delivery_id": "…"
}
```

`matches` holds the closest ones, `count` says how many there were; the rest are
in **MarkMesh → Name Watch → Get New Marks**. Branch on `type` when a trigger
receives both.

Enable **Raw Payload** in the trigger's options if you'd rather handle the
envelope yourself.

## Details

### Credentials

1. In MarkMesh, open **API › Keys** and create an API key.
2. In n8n, add a **MarkMesh API** credential and paste the key.

The key decides which workspace the connection reaches. There's no workspace
ID to look up and no environment to select.

| Key | Acts on |
|---|---|
| `mm_live_*` | Your live workspace |
| `mm_test_*` | Your sandbox |

**Sandbox keys don't deliver webhooks.** The event is recorded in the
MarkMesh delivery ledger as skipped rather than sent, so you can see that it
happened, but a trigger on a sandbox key won't fire. Use a live key to test
the trigger. The action node works with either.

### Nodes

#### MarkMesh Trigger

Starts a workflow when a watched trademark filing changes, or when a watched
name finds a new mark like it.

Activating the workflow registers a webhook endpoint on your MarkMesh
workspace. Deactivating it removes the endpoint again, so nothing is left
behind.

Every delivery is verified before the workflow runs: HMAC-SHA256 over the raw
request body, constant-time comparison, and a five-minute timestamp window so
a captured request can't be replayed later. **A delivery that fails
verification is rejected with a 401 and doesn't start your workflow.**

Subscribe to everything (leave **Events** empty), or pick from: `filed`,
`published`, `registered`, `renewed`, `abandoned`, `expired`,
`owner_changed`, `renewal_reminder`, `renewal_overdue` and
`name_watch.match`. An opposition raises no event; it is in a filing's history
(**Filing → Get History**), where its office reports oppositions.

**Coming from 0.3.x?** Eight events are gone from the list, because MarkMesh
never sent them and refuses a subscription to them: `opposition_filed`,
`opposition_resolved`, `agent_changed`, `address_changed`, `deadline_created`,
`deadline_missed`, `deadline_extended` and `office_action_received`. Open the
trigger, take them out and activate the workflow again.

#### MarkMesh

| Resource | Operations |
|---|---|
| **Search** | Search registers by mark text, across one or more offices |
| **Trademark** | Get, Get Many |
| **Filing** | Get, Get Many, Get History (what happened at the office since it was filed) |
| **Watch** | Start (a filing of yours, or somebody else's mark by office and number), Get Many, Delete |
| **Name Watch** | Start, Get New Marks, Get Many, Delete |
| **Webhook Endpoint** | Send Test Event, Get Many |

Search finds marks that sound like the query too, and says in `match` why each
result is there: `same`, `sounds_alike` or `similar_spelling`.

Search results include a `_meta` object with the per-office outcome: which
offices answered, which failed, which timed out. **Check it.** A workflow
that can't see that half the offices timed out will treat a partial result
set as a complete one.

### Compatibility

| | Requirement |
|---|---|
| **n8n** | 1.x (`n8nNodesApiVersion: 1`) |
| **Node.js** | 20.15 or later, matching n8n's own requirement |

The trigger can't deliver to `http://localhost`. MarkMesh checks that a
destination is publicly reachable and refuses private, loopback and
link-local addresses. To develop against a local n8n, use
`n8n start --tunnel` or a deployed instance.

### Verifying deliveries outside n8n

If you consume MarkMesh webhooks elsewhere, the signature is the same shape
as Stripe's:

```
MarkMesh-Signature: t=<unix seconds>,v1=<hex hmac-sha256>
```

Recompute `HMAC-SHA256(secret, "<t>.<raw body>")` and compare in constant
time. **Use the raw body bytes.** Re-serialising parsed JSON changes key
order and whitespace, and the signature won't match. That's the most common
mistake with this scheme.

### Development

```bash
npm install
npm run build     # compile TypeScript, copy icons into dist/
npm run lint      # n8n's community-node rules
npm run format
```

Try it against a local n8n:

```bash
npm run build
npm link
cd ~/.n8n && npm link n8n-nodes-markmesh
```

Pull requests are welcome.

## Links

- [markmesh.com](https://markmesh.com)
- [get-started.md](https://markmesh.com/get-started.md): a setup playbook to
  hand an agent
- [API docs](https://markmesh.com/api/docs): the REST API and OpenAPI spec
- [Coverage](https://markmesh.com/coverage): what MarkMesh holds, per register
- [n8n community nodes documentation](https://docs.n8n.io/integrations/community-nodes/)
- [Creating nodes for n8n](https://docs.n8n.io/integrations/creating-nodes/)

## Support and security

- **A bug or a question about the nodes:** open a
  [GitHub issue](https://github.com/team-markmesh/n8n-nodes-markmesh/issues).
- **A security issue:** email [security@markmesh.com](mailto:security@markmesh.com)
  (see [markmesh.com/security](https://markmesh.com/security)). Please never
  report one in a public issue.

## License

[MIT](LICENSE.md). © MarkMesh Ltd.

n8n is a trademark of n8n GmbH. This is a community node, not published or
endorsed by n8n.
