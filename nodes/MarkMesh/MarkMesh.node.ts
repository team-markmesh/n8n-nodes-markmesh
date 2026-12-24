import type {
	IDataObject,
	JsonObject,
	IExecuteFunctions,
	INodeExecutionData,
	INodeType,
	INodeTypeDescription,
} from 'n8n-workflow';
import { NodeApiError, NodeConnectionTypes, NodeOperationError } from 'n8n-workflow';

import { flattenResponse, markMeshApiRequest } from './GenericFunctions';

export class MarkMesh implements INodeType {
	description: INodeTypeDescription = {
		displayName: 'MarkMesh',
		name: 'markMesh',
		// Themed pair: a single asset is legible on only one of n8n's
		// two canvas backgrounds.
		icon: { light: 'file:markmesh.svg', dark: 'file:markmesh.dark.svg' },
		group: ['transform'],
		version: 1,
		subtitle: '={{$parameter["operation"] + ": " + $parameter["resource"]}}',
		description: 'Search trademark registers and manage a trademark portfolio',
		// Exposed to AI agents as a tool. Trademark lookup is exactly
		// the kind of grounded, citable retrieval an agent should be
		// doing rather than recalling from training data.
		usableAsTool: true,
		defaults: {
			name: 'MarkMesh',
		},
		inputs: [NodeConnectionTypes.Main],
		outputs: [NodeConnectionTypes.Main],
		credentials: [
			{
				name: 'markMeshApi',
				required: true,
			},
		],
		properties: [
			{
				displayName: 'Resource',
				name: 'resource',
				type: 'options',
				noDataExpression: true,
				options: [
					{ name: 'Filing', value: 'filing' },
					{ name: 'Name Watch', value: 'nameWatch' },
					{ name: 'Search', value: 'search' },
					{ name: 'Trademark', value: 'trademark' },
					{ name: 'Watch', value: 'watch' },
					{ name: 'Webhook Endpoint', value: 'endpoint' },
				],
				default: 'search',
			},

			// -- Search ------------------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['search'] } },
				options: [
					{
						name: 'Search Registers',
						value: 'search',
						description: 'Search trademark registers by mark text',
						action: 'Search trademark registers',
					},
				],
				default: 'search',
			},
			{
				displayName: 'Query',
				name: 'query',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'ACME',
				description: 'Mark text to search for (at least 2 characters)',
				displayOptions: { show: { resource: ['search'] } },
			},
			{
				displayName: 'Offices',
				name: 'offices',
				type: 'string',
				default: '',
				placeholder: 'EU,DE',
				description:
					'Comma-separated country codes. Leave empty for the default set. Every result says which office answered and whether it was answered from the MarkMesh index or fetched live.',
				displayOptions: { show: { resource: ['search'] } },
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: {
					minValue: 1,
				},
				default: 50,
				description: 'Max number of results to return',
				displayOptions: { show: { resource: ['search'] } },
			},

			// -- Trademark / Filing ------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['trademark'] } },
				options: [
					{
						name: 'Get',
						value: 'get',
						description: 'Get a single record by ID',
						action: 'Get a record',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List records in your workspace',
						action: 'Get many records',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['filing'] } },
				options: [
					{
						name: 'Get',
						value: 'get',
						description: 'Get a single record by ID',
						action: 'Get a filing',
					},
					{
						name: 'Get History',
						value: 'history',
						description: 'What happened to the mark at its office since it was filed',
						action: 'Get the history of a filing',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List records in your workspace',
						action: 'Get many filings',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'ID',
				name: 'recordId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: { resource: ['trademark', 'filing'], operation: ['get', 'history'] },
				},
			},

			// -- Watch -------------------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['watch'] } },
				options: [
					{
						name: 'Delete',
						value: 'delete',
						description: 'Stop watching a filing',
						action: 'Delete a watch',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List the watches your workspace has started',
						action: 'Get many watches',
					},
					{
						name: 'Start',
						value: 'create',
						description: 'Start watching a filing so its changes fire events',
						action: 'Start a watch',
					},
				],
				default: 'getAll',
			},
			{
				displayName:
					'The MarkMesh Trigger only fires for filings that are being watched. Start a watch here for any filing whose changes should reach this workflow. Watches need the Professional plan.',
				name: 'watchNotice',
				type: 'notice',
				default: '',
				displayOptions: { show: { resource: ['watch'], operation: ['create'] } },
			},
			{
				displayName: 'Mark to Watch',
				name: 'watchBy',
				type: 'options',
				options: [
					{ name: 'A Filing of Your Workspace', value: 'filing' },
					{
						name: 'Somebody Else’s Mark, by Office and Number',
						value: 'number',
						description: 'It is watched without becoming one of your trademarks',
					},
				],
				default: 'filing',
				displayOptions: { show: { resource: ['watch'], operation: ['create'] } },
			},
			{
				displayName: 'Filing ID',
				name: 'filingId',
				type: 'string',
				required: true,
				default: '',
				description: 'The filing to watch. Find it with the Filing resource.',
				displayOptions: {
					show: { resource: ['watch'], operation: ['create'] },
					hide: { watchBy: ['number'] },
				},
			},
			{
				displayName: 'Office',
				name: 'office',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'EU',
				description: 'The office of the mark, as a code such as EU, DE or US',
				displayOptions: {
					show: { resource: ['watch'], operation: ['create'], watchBy: ['number'] },
				},
			},
			{
				displayName: 'Number',
				name: 'number',
				type: 'string',
				required: true,
				default: '',
				description: 'The application or registration number at that office',
				displayOptions: {
					show: { resource: ['watch'], operation: ['create'], watchBy: ['number'] },
				},
			},
			{
				displayName: 'Notify',
				name: 'recipientMode',
				type: 'options',
				options: [
					{ name: 'All Members', value: 'all_members' },
					{ name: 'A Specific User', value: 'specific_user' },
				],
				default: 'all_members',
				description:
					'Who also receives the normal in-app and email notification. Webhook delivery to this workflow happens either way.',
				displayOptions: { show: { resource: ['watch'], operation: ['create'] } },
			},
			{
				displayName: 'Recipient User ID',
				name: 'recipientUserId',
				type: 'string',
				required: true,
				default: '',
				description: 'Must be a member of your workspace',
				displayOptions: {
					show: { resource: ['watch'], operation: ['create'], recipientMode: ['specific_user'] },
				},
			},
			{
				displayName: 'Watch ID',
				name: 'watchId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['watch'], operation: ['delete'] } },
			},

			// -- Name watch --------------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['nameWatch'] } },
				options: [
					{
						name: 'Delete',
						value: 'delete',
						description: 'Stop watching a name. The marks it found are deleted with it.',
						action: 'Delete a name watch',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List the names your workspace watches',
						action: 'Get many name watches',
					},
					{
						name: 'Get New Marks',
						value: 'matches',
						description: 'List the new marks your name watches found, newest first',
						action: 'Get new marks like a watched name',
					},
					{
						name: 'Start',
						value: 'create',
						description: 'Hear when somebody files a new mark like a name',
						action: 'Start a name watch',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Name',
				name: 'watchedName',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'NORDLICHT',
				description:
					'The name to watch, filed or not. Marks filed before the watch begins are not reported. Needs the Professional plan.',
				displayOptions: { show: { resource: ['nameWatch'], operation: ['create'] } },
			},
			{
				displayName: 'Nice Classes',
				name: 'niceClasses',
				type: 'string',
				default: '',
				placeholder: '9,42',
				description:
					'Comma-separated, 1 to 45. Leave empty for all. Naming classes keeps a common word quiet.',
				displayOptions: { show: { resource: ['nameWatch'], operation: ['create'] } },
			},
			{
				displayName: 'Offices',
				name: 'watchOffices',
				type: 'string',
				default: '',
				placeholder: 'EU,DE',
				description:
					'Comma-separated codes. Leave empty for every register MarkMesh holds. The answer says in "registers" where new marks can be seen yet.',
				displayOptions: { show: { resource: ['nameWatch'], operation: ['create'] } },
			},
			{
				displayName: 'Name Watch ID',
				name: 'nameWatchId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['nameWatch'], operation: ['delete'] } },
			},
			{
				displayName: 'Since',
				name: 'since',
				type: 'dateTime',
				default: '',
				description:
					'Only marks found after this time. Leave empty for all that are not marked as not relevant.',
				displayOptions: { show: { resource: ['nameWatch'], operation: ['matches'] } },
			},

			// -- Webhook endpoint --------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['endpoint'] } },
				options: [
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List your workspace’s webhook endpoints and their health',
						action: 'Get many webhook endpoints',
					},
					{
						name: 'Send Test Event',
						value: 'testFire',
						description:
							'Send a synthetic webhook.test delivery to an endpoint to prove it is reachable',
						action: 'Send a test event to a webhook endpoint',
					},
				],
				default: 'testFire',
			},
			{
				displayName:
					'A test event proves the URL, the TLS and your signature check end to end, without waiting for a watched filing to change. It carries no filing: the type is webhook.test, so a workflow branching on the filing.* events will not match it.',
				name: 'testFireNotice',
				type: 'notice',
				default: '',
				displayOptions: { show: { resource: ['endpoint'], operation: ['testFire'] } },
			},
			{
				displayName: 'Endpoint ID',
				name: 'endpointId',
				type: 'string',
				required: true,
				default: '',
				description:
					'The endpoint to test. Use Get Many to find it, or read it from the MarkMesh webhooks page.',
				displayOptions: { show: { resource: ['endpoint'], operation: ['testFire'] } },
			},

			// -- Shared list controls ----------------------------------
			{
				displayName: 'Return All',
				name: 'returnAll',
				type: 'boolean',
				default: false,
				description: 'Whether to return all results or only up to a given limit',
				displayOptions: {
					show: {
						resource: ['trademark', 'filing', 'watch', 'nameWatch', 'endpoint'],
						operation: ['getAll', 'matches'],
					},
				},
			},
			{
				displayName: 'Limit',
				name: 'limit',
				type: 'number',
				typeOptions: {
					minValue: 1,
				},
				default: 50,
				description: 'Max number of results to return',
				displayOptions: {
					show: {
						resource: ['trademark', 'filing', 'watch', 'nameWatch', 'endpoint'],
						operation: ['getAll', 'matches'],
						returnAll: [false],
					},
				},
			},
		],
	};

	async execute(this: IExecuteFunctions): Promise<INodeExecutionData[][]> {
		const items = this.getInputData();
		const returnData: INodeExecutionData[] = [];

		const resource = this.getNodeParameter('resource', 0) as string;
		const operation = this.getNodeParameter('operation', 0) as string;

		for (let i = 0; i < items.length; i++) {
			try {
				const results = await run.call(this, resource, operation, i);

				returnData.push(...results.map((json) => ({ json, pairedItem: { item: i } })));
			} catch (error) {
				// One bad input item should not discard the work already
				// done for the others — that is what "continue on fail"
				// is for, and a batch of trademark lookups is exactly the
				// case where it matters.
				if (this.continueOnFail()) {
					returnData.push({
						json: { error: (error as Error).message },
						pairedItem: { item: i },
					});
					continue;
				}

				// Wrapped rather than re-thrown raw: n8n renders a
				// NodeApiError with the node, the request and the response,
				// which is what makes a failing step debuggable from the
				// canvas instead of a bare stack trace.
				throw new NodeApiError(this.getNode(), error as JsonObject);
			}
		}

		return [returnData];
	}
}

async function run(
	this: IExecuteFunctions,
	resource: string,
	operation: string,
	i: number,
): Promise<IDataObject[]> {
	if (resource === 'search') {
		const q = this.getNodeParameter('query', i) as string;
		const offices = this.getNodeParameter('offices', i, '') as string;
		const limit = this.getNodeParameter('limit', i, 25) as number;

		const qs: IDataObject = { q, limit };

		if (offices.trim() !== '') {
			qs.offices = offices.replace(/\s/g, '');
		}

		const response = await markMeshApiRequest.call(this, 'GET', '/search', undefined, qs);

		// Search is a plain controller, not a JSON:API resource route:
		// `data` is already a flat array of hits, so it does NOT go
		// through `flattenResponse` (which would look for
		// `attributes` and return a page of `{ id: undefined }`).
		const results = (response.data ?? []) as IDataObject[];

		// `meta` carries the per-office health — which offices answered,
		// which failed, which timed out. Attached to every row because a
		// workflow that cannot see that half the offices timed out will
		// silently treat a partial result set as a complete one.
		return results.map((result) => ({ ...result, _meta: response.meta ?? null }));
	}

	if (resource === 'trademark' || resource === 'filing') {
		const path = resource === 'trademark' ? '/trademarks' : '/filings';

		if (operation === 'get') {
			const id = this.getNodeParameter('recordId', i) as string;
			return flattenResponse(await markMeshApiRequest.call(this, 'GET', `${path}/${id}`));
		}

		if (operation === 'history') {
			const id = this.getNodeParameter('recordId', i) as string;
			// One item with the list and what the office reports at all
			// (`covers`): entries alone would let a workflow read "no
			// opposition" out of an office that publishes none.
			const response = await markMeshApiRequest.call(
				this,
				'GET',
				`${path}/${id}/history`,
				undefined,
				{
					limit: 500,
				},
			);
			return [{ filing_id: id, ...response }];
		}

		return await getAll.call(this, path, i);
	}

	if (resource === 'watch') {
		if (operation === 'getAll') {
			return await getAll.call(this, '/filing-watches', i);
		}

		if (operation === 'create') {
			const recipientMode = this.getNodeParameter('recipientMode', i) as string;
			// Workflows saved before 0.4.0 have no `watchBy`: a filing.
			const byNumber = this.getNodeParameter('watchBy', i, 'filing') === 'number';

			const attributes: IDataObject = {
				...(byNumber
					? {
							office: this.getNodeParameter('office', i) as string,
							number: this.getNodeParameter('number', i) as string,
						}
					: { filing_id: this.getNodeParameter('filingId', i) as string }),
				recipient_mode: recipientMode,
			};

			if (recipientMode === 'specific_user') {
				attributes.recipient_user_id = this.getNodeParameter('recipientUserId', i) as string;
			}

			const response = await markMeshApiRequest.call(this, 'POST', '/filing-watches', {
				data: { type: 'filing_watch', attributes },
			});

			return flattenResponse(response);
		}

		if (operation === 'delete') {
			const id = this.getNodeParameter('watchId', i) as string;
			await markMeshApiRequest.call(this, 'DELETE', `/filing-watches/${id}`);
			return [{ success: true, id }];
		}
	}

	if (resource === 'nameWatch') {
		if (operation === 'getAll') {
			return await getAll.call(this, '/name-watches', i);
		}

		if (operation === 'matches') {
			const since = this.getNodeParameter('since', i, '') as string;
			return await getAll.call(
				this,
				'/name-watch-matches',
				i,
				since ? { since: new Date(since).toISOString() } : {},
			);
		}

		if (operation === 'create') {
			const classes = list(this.getNodeParameter('niceClasses', i, '') as string);
			const offices = list(this.getNodeParameter('watchOffices', i, '') as string);

			const attributes: IDataObject = {
				name: this.getNodeParameter('watchedName', i) as string,
				...(classes.length > 0 ? { nice_classes: classes.map(Number) } : {}),
				...(offices.length > 0 ? { offices } : {}),
			};

			const response = await markMeshApiRequest.call(this, 'POST', '/name-watches', {
				data: { type: 'name_watch', attributes },
			});

			return flattenResponse(response);
		}

		if (operation === 'delete') {
			const id = this.getNodeParameter('nameWatchId', i) as string;
			await markMeshApiRequest.call(this, 'DELETE', `/name-watches/${id}`);
			return [{ success: true, id }];
		}
	}

	if (resource === 'endpoint') {
		if (operation === 'getAll') {
			return await getAll.call(this, '/webhook-endpoints', i);
		}

		if (operation === 'testFire') {
			const id = this.getNodeParameter('endpointId', i) as string;

			const response = await markMeshApiRequest.call(
				this,
				'PATCH',
				`/webhook-endpoints/${id}/test-fire`,
				// `id` is required in the body as well as the path — the
				// JSON:API convention MarkMesh follows for every update
				// route. `attributes` is empty because the action takes
				// nothing; it is the request that matters, not its content.
				{ data: { type: 'webhook_endpoint', id, attributes: {} } },
			);

			// The delivery id rides in top-level `meta`, not in the
			// resource — so it is lifted out here or it is lost.
			// Without it the user cannot tell which row in the delivery
			// ledger was their own test.
			const deliveryId = (response.meta as IDataObject)?.delivery_id ?? null;

			return flattenResponse(response).map((endpoint) => ({
				...endpoint,
				delivery_id: deliveryId,
			}));
		}
	}

	throw new NodeOperationError(
		this.getNode(),
		`Unsupported operation "${operation}" on resource "${resource}"`,
	);
}

/** "9, 42" as ["9", "42"]. */
function list(value: string): string[] {
	return value
		.split(',')
		.map((part) => part.trim())
		.filter((part) => part !== '');
}

/** Offset pagination over a JSON:API collection route. */
async function getAll(
	this: IExecuteFunctions,
	path: string,
	i: number,
	query: IDataObject = {},
): Promise<IDataObject[]> {
	const returnAll = this.getNodeParameter('returnAll', i, false) as boolean;
	const limit = this.getNodeParameter('limit', i, 50) as number;

	// The API caps a page well below this; the page size is a request,
	// not a promise, which is why the loop trusts the response length
	// rather than assuming it got what it asked for.
	const pageSize = returnAll ? 100 : Math.min(limit, 100);

	const collected: IDataObject[] = [];
	let offset = 0;

	for (;;) {
		const response = await markMeshApiRequest.call(this, 'GET', path, undefined, {
			...query,
			'page[limit]': pageSize,
			'page[offset]': offset,
		});

		const page = flattenResponse(response);
		collected.push(...page);

		if (!returnAll && collected.length >= limit) {
			return collected.slice(0, limit);
		}

		// A short page means the end. Guarding on `page.length === 0`
		// alone would cost one wasted request per run, and guarding on
		// the requested size alone would loop for ever if the server
		// capped it lower than we asked.
		if (page.length === 0 || page.length < pageSize) {
			return collected;
		}

		offset += page.length;
	}
}
