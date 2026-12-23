import { createHmac, timingSafeEqual } from 'crypto';
import type {
	IDataObject,
	IHookFunctions,
	INodeType,
	INodeTypeDescription,
	IWebhookFunctions,
	IWebhookResponseData,
} from 'n8n-workflow';
import { NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { eventTypeOptions, markMeshApiRequest } from './GenericFunctions';

/** Matches the server's tolerance. Bounds how long a captured delivery stays replayable. */
const TOLERANCE_SECONDS = 300;

export class MarkMeshTrigger implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'MarkMesh Trigger',
		name: 'markMeshTrigger',
		// Themed pair: see the note in MarkMesh.node.ts.
		icon: { light: 'file:markmesh.svg', dark: 'file:markmesh.dark.svg' },
		group: ['trigger'],
		version: 1,
		subtitle: '=Trademark events',
		description:
			'Starts the workflow when a watched trademark filing changes, or a watched name finds a new mark like it',
		// No `usableAsTool`: n8n's community-package scan now refuses it on
		// trigger nodes ("Trigger nodes cannot be invoked as AI tools"),
		// where its earlier lint asked for it on every node class.
		defaults: {
			name: 'MarkMesh Trigger',
		},
		inputs: [],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'markMeshApi',
				required: true,
			},
		],
		webhooks: [
			{
				name: 'default',
				httpMethod: 'POST',
				responseMode: 'onReceived',
				path: 'webhook',
			},
		],
		properties: [
			{
				displayName:
					'MarkMesh only sends events for what your workspace is <b>watching</b>. If this trigger never fires, check that a watch exists. Start one with the MarkMesh node (Watch or Name Watch), or on the Watches page.',
				name: 'watchNotice',
				type: 'notice',
				default: '',
			},
			{
				displayName: 'Events',
				name: 'events',
				type: 'multiOptions',
				options: eventTypeOptions(),
				default: [],
				description:
					'Which events start the workflow. Leave empty to receive every event type: changes of watched filings, and new marks like a watched name.',
			},
			{
				displayName: 'Description',
				name: 'description',
				type: 'string',
				default: '',
				placeholder: 'n8n: renewal alerts',
				description:
					'Shown against this endpoint in the MarkMesh delivery ledger, so a failing integration is identifiable',
			},
			{
				displayName: 'Options',
				name: 'options',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				options: [
					{
						displayName: 'Raw Payload',
						name: 'rawPayload',
						type: 'boolean',
						default: false,
						description:
							'Whether to output the delivery envelope verbatim instead of the flattened event fields',
					},
				],
			},
		],
	};

	webhookMethods = {
		default: {
			// n8n calls this before create. Returning false every time
			// would orphan an endpoint in MarkMesh on every workflow
			// re-activation, and the org would slowly accumulate dead
			// endpoints that still count against delivery volume.
			async checkExists(this: IHookFunctions): Promise<boolean> {
				const webhookData = this.getWorkflowStaticData('node');

				if (webhookData.webhookId === undefined) {
					return false;
				}

				try {
					const response = await markMeshApiRequest.call(
						this,
						'GET',
						`/webhook-endpoints/${webhookData.webhookId}`,
					);

					const attributes = ((response.data as IDataObject)?.attributes ?? {}) as IDataObject;

					// An endpoint MarkMesh auto-disabled after repeated
					// delivery failures still exists, but will never fire
					// again. Treat it as absent so re-activating the
					// workflow registers a working one — re-activation is
					// exactly the moment a user is trying to fix this.
					if (attributes.status === 'disabled') {
						return false;
					}

					// The workflow's webhook URL can change (renamed
					// workflow, moved instance). If it has, the stored
					// endpoint points somewhere stale.
					return attributes.url === this.getNodeWebhookUrl('default');
				} catch (error) {
					delete webhookData.webhookId;
					delete webhookData.webhookSecret;
					return false;
				}
			},

			async create(this: IHookFunctions): Promise<boolean> {
				const webhookUrl = this.getNodeWebhookUrl('default') as string;
				const events = this.getNodeParameter('events', []) as string[];
				const description = this.getNodeParameter('description', '') as string;

				// n8n's own test-webhook URLs are not reachable from
				// outside, and MarkMesh validates the destination at
				// registration — so fail here with something the user can
				// act on rather than surfacing a raw 422.
				if (webhookUrl.includes('//localhost')) {
					throw new NodeOperationError(
						this.getNode(),
						'MarkMesh cannot deliver to localhost. Use a publicly reachable n8n instance, or a tunnel, to test this trigger.',
					);
				}

				const body: IDataObject = {
					data: {
						type: 'webhook_endpoint',
						attributes: {
							url: webhookUrl,
							event_types: events,
							// `organization_id` is deliberately omitted —
							// the API resolves it from the API key's own
							// organisation, so the user never has to find
							// and paste a workspace UUID.
							...(description ? { description } : {}),
						},
					},
				};

				const response = await markMeshApiRequest.call(this, 'POST', '/webhook-endpoints', body);

				const id = (response.data as IDataObject)?.id as string | undefined;
				const secret = (response.meta as IDataObject)?.secret as string | undefined;

				if (!id) {
					throw new NodeOperationError(
						this.getNode(),
						'MarkMesh did not return a webhook endpoint id.',
					);
				}

				// The secret is returned on THIS response only. Losing it
				// means every later delivery fails verification with no way
				// to recover but re-registering, so refuse to activate
				// rather than run a trigger that silently trusts anything.
				if (!secret) {
					throw new NodeOperationError(
						this.getNode(),
						'MarkMesh did not return a signing secret, so deliveries could not be verified. Check that your MarkMesh instance is up to date.',
					);
				}

				const webhookData = this.getWorkflowStaticData('node');
				webhookData.webhookId = id;
				webhookData.webhookSecret = secret;

				return true;
			},

			async delete(this: IHookFunctions): Promise<boolean> {
				const webhookData = this.getWorkflowStaticData('node');

				if (webhookData.webhookId === undefined) {
					return true;
				}

				try {
					await markMeshApiRequest.call(
						this,
						'DELETE',
						`/webhook-endpoints/${webhookData.webhookId}`,
					);
				} catch (error) {
					// Already gone, or the key lost access. Either way the
					// local state must be cleared, or the next activation
					// would try to reuse an id that no longer resolves.
					//
					// Logged rather than swallowed: a delete that keeps
					// failing leaves live endpoints in MarkMesh for every
					// deactivation, and silence is how that accumulates
					// unnoticed until the org is full of dead endpoints.
					this.logger.warn(
						`MarkMesh Trigger: could not delete webhook endpoint ${webhookData.webhookId}: ${
							(error as Error).message
						}`,
					);
					return false;
				} finally {
					delete webhookData.webhookId;
					delete webhookData.webhookSecret;
				}

				return true;
			},
		},
	};

	async webhook(this: IWebhookFunctions): Promise<IWebhookResponseData> {
		const req = this.getRequestObject();
		const headers = this.getHeaderData() as IDataObject;
		const webhookData = this.getWorkflowStaticData('node');
		const secret = webhookData.webhookSecret as string | undefined;

		if (!secret) {
			throw new NodeOperationError(
				this.getNode(),
				'No signing secret stored for this trigger. Deactivate and reactivate the workflow to re-register it with MarkMesh.',
			);
		}

		// Verified against the RAW bytes. n8n exposes the parsed body as
		// `req.body`; re-serialising it would reorder keys and change
		// whitespace, and the signature would never match — the single
		// most common mistake with this scheme.
		const rawBody: Buffer | undefined = (req as unknown as { rawBody?: Buffer }).rawBody;
		const payload = rawBody ? rawBody.toString('utf8') : JSON.stringify(req.body);

		const signature = headers['markmesh-signature'] as string | undefined;

		if (!verifySignature(payload, signature, secret)) {
			// Refuse, do not run. A trigger that fires on an unverified
			// body lets anyone who learns the webhook URL inject
			// trademark events into the customer's automation.
			return {
				webhookResponse: {
					status: 401,
					body: { error: 'invalid signature' },
				},
				noWebhookResponse: false,
			};
		}

		const body = req.body as IDataObject;
		const options = this.getNodeParameter('options', {}) as IDataObject;

		if (options.rawPayload === true) {
			return { workflowData: [this.helpers.returnJsonArray([body])] };
		}

		const data = (body.data as IDataObject) ?? {};

		// A test fire carries no filing, so it is not forced into the
		// filing shape. Emitting `filing: undefined, trademark:
		// undefined, provenance: undefined` would invite a workflow to
		// read those keys and treat the nils as real, which is the same
		// mistake the API avoids by omitting them rather than nulling
		// them. `test` is passed through so a branch can route on it
		// without string-matching the type.
		if (body.test === true) {
			return {
				workflowData: [
					this.helpers.returnJsonArray([
						{
							id: body.id,
							type: body.type,
							test: true,
							occurred_at: body.occurred_at,
							api_version: body.api_version,
							message: data.message,
							endpoint: data.endpoint,
							delivery_id: headers['markmesh-delivery-id'],
						},
					]),
				],
			};
		}

		// New marks like a watched name: a watch and a list, no filing. Not
		// forced into the filing shape, for the reason given above.
		if (body.type === 'name_watch.match') {
			return {
				workflowData: [
					this.helpers.returnJsonArray([
						{
							id: body.id,
							type: body.type,
							occurred_at: body.occurred_at,
							api_version: body.api_version,
							name_watch: data.name_watch,
							count: data.count,
							matches: data.matches,
							delivery_id: headers['markmesh-delivery-id'],
						},
					]),
				],
			};
		}

		// Flattened so a user can write `$json.filing.status` rather than
		// digging through the envelope, but `provenance` is kept intact —
		// which office said this, when it was reconciled, and the citation
		// URL are the whole reason the event is defensible downstream.
		return {
			workflowData: [
				this.helpers.returnJsonArray([
					{
						id: body.id,
						type: body.type,
						occurred_at: body.occurred_at,
						api_version: body.api_version,
						event: data.event,
						filing: data.filing,
						trademark: data.trademark,
						provenance: data.provenance,
						delivery_id: headers['markmesh-delivery-id'],
					},
				]),
			],
		};
	}
}

/**
 * Verifies a `MarkMesh-Signature` header.
 *
 * Constant-time compare, and the timestamp is checked because it is
 * inside the signed string — a captured delivery replayed an hour later
 * carries a valid signature over a stale timestamp, and only the window
 * check rejects it.
 */
function verifySignature(payload: string, header: string | undefined, secret: string): boolean {
	if (!header) {
		return false;
	}

	const parts = header.split(',').map((part) => part.split('=', 2));
	const timestamp = parts.find(([key]) => key === 't')?.[1];
	const signatures = parts.filter(([key]) => key === 'v1').map(([, value]) => value);

	if (!timestamp || signatures.length === 0) {
		return false;
	}

	const parsed = Number.parseInt(timestamp, 10);

	if (Number.isNaN(parsed)) {
		return false;
	}

	// Both directions: a receiver that only rejected old timestamps would
	// accept one minted with a forward-set clock.
	if (Math.abs(Math.floor(Date.now() / 1000) - parsed) > TOLERANCE_SECONDS) {
		return false;
	}

	const expected = createHmac('sha256', secret).update(`${timestamp}.${payload}`).digest('hex');
	const expectedBuffer = Buffer.from(expected, 'utf8');

	return signatures.some((candidate) => {
		const candidateBuffer = Buffer.from(candidate, 'utf8');

		// timingSafeEqual throws on a length mismatch, which would itself
		// leak length by turning into a different failure mode.
		if (candidateBuffer.length !== expectedBuffer.length) {
			return false;
		}

		return timingSafeEqual(candidateBuffer, expectedBuffer);
	});
}
