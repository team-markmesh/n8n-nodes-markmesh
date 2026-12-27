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
		description:
			'Search trademark registers, check names for conflicts and keep a trademark portfolio',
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
					{ name: 'Client', value: 'client' },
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
						name: 'Check Names for Conflicts',
						value: 'conflicts',
						description:
							'Find existing marks that overlap up to 50 proposed names. Returns the marks, never a verdict.',
						action: 'Check names for conflicts',
					},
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
				displayOptions: { show: { resource: ['search'], operation: ['search'] } },
			},
			{
				displayName: 'Names',
				name: 'names',
				type: 'string',
				typeOptions: { rows: 3 },
				required: true,
				default: '',
				placeholder: 'NORTHSTAR',
				description:
					'One proposed name per line, up to 50. The whole list is one call and counts as one request. More than five are answered from the MarkMesh index alone, without asking an office live.',
				displayOptions: { show: { resource: ['search'], operation: ['conflicts'] } },
			},
			{
				displayName: 'Offices',
				name: 'offices',
				type: 'string',
				default: '',
				placeholder: 'EU,DE',
				description:
					'Comma-separated country codes or office names. Leave empty for EU, DE and US. A search also takes "all", for every register MarkMesh holds.',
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
			{
				displayName: 'Options',
				name: 'searchOptions',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: { show: { resource: ['search'], operation: ['search'] } },
				options: [
					{
						displayName: 'Include International Registrations',
						name: 'includeInternational',
						type: 'boolean',
						default: true,
						description:
							'Whether to include international (WIPO) registrations that designate a searched territory',
					},
					{
						displayName: 'Nice Classes',
						name: 'niceClasses',
						type: 'string',
						default: '',
						placeholder: '9,42',
						description:
							'Comma-separated, 1 to 45. Marks whose classes MarkMesh does not hold are still returned.',
					},
					{
						displayName: 'Sounds Alike',
						name: 'soundsAlike',
						type: 'boolean',
						default: true,
						description:
							'Whether to also find marks that sound like the query but are spelt otherwise (names in Latin, Cyrillic and Greek script)',
					},
				],
			},
			{
				displayName: 'Options',
				name: 'conflictOptions',
				type: 'collection',
				placeholder: 'Add option',
				default: {},
				displayOptions: { show: { resource: ['search'], operation: ['conflicts'] } },
				options: [
					{
						displayName: 'Nice Classes',
						name: 'niceClasses',
						type: 'string',
						default: '',
						placeholder: '9,42',
						description:
							'Comma-separated, 1 to 45. Each mark found says in "shared_nice_classes" which of them it shares.',
					},
					{
						displayName: 'Sounds Alike',
						name: 'soundsAlike',
						type: 'boolean',
						default: true,
						description:
							'Whether to also find marks that sound like the names but are spelt otherwise (names in Latin, Cyrillic and Greek script)',
					},
				],
			},

			// -- Client ------------------------------------------------
			{
				displayName: 'Operation',
				name: 'operation',
				type: 'options',
				noDataExpression: true,
				displayOptions: { show: { resource: ['client'] } },
				options: [
					{
						name: 'Close',
						value: 'close',
						description: 'Set a client to closed. It can be restored in MarkMesh.',
						action: 'Close a client',
					},
					{
						name: 'Create',
						value: 'create',
						description: 'Add a client, the holder of the marks you keep for them',
						action: 'Create a client',
					},
					{
						name: 'Delete',
						value: 'delete',
						description:
							'Delete a closed client for good, with its trademarks, their filings and watches. Cannot be undone.',
						action: 'Delete a client',
					},
					{
						name: 'Get Many',
						value: 'getAll',
						description: 'List the clients of your workspace',
						action: 'Get many clients',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Client ID',
				name: 'clientId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: { show: { resource: ['client'], operation: ['close', 'delete'] } },
			},
			{
				displayName:
					'This deletes the client, its trademarks, their filings, history and watches for good. MarkMesh refuses a client that is not closed.',
				name: 'clientDeleteNotice',
				type: 'notice',
				default: '',
				displayOptions: { show: { resource: ['client'], operation: ['delete'] } },
			},
			{
				displayName: 'Client Name',
				name: 'newClientName',
				type: 'string',
				required: true,
				default: '',
				description: 'The full legal or business name',
				displayOptions: { show: { resource: ['client'], operation: ['create'] } },
			},
			{
				displayName: 'Additional Fields',
				name: 'clientFields',
				type: 'collection',
				placeholder: 'Add Field',
				default: {},
				displayOptions: { show: { resource: ['client'], operation: ['create'] } },
				options: [
					{
						displayName: 'External ID',
						name: 'external_id',
						type: 'string',
						default: '',
						description: 'Your own reference, such as the number in your CRM or billing system',
					},
					{
						displayName: 'Notes',
						name: 'notes',
						type: 'string',
						default: '',
					},
					{
						displayName: 'Type',
						name: 'type',
						type: 'options',
						options: [
							{ name: 'Company', value: 'company' },
							{ name: 'Government', value: 'government' },
							{ name: 'Individual', value: 'individual' },
							{ name: 'Nonprofit', value: 'nonprofit' },
							{ name: 'Other', value: 'other' },
						],
						default: 'company',
					},
				],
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
					{
						name: 'Import From Office',
						value: 'import',
						description: 'Add a filing to your workspace by office and number',
						action: 'Import a filing from its office',
					},
					{
						name: 'Refresh From Office',
						value: 'refresh',
						description:
							'Fetch a filing from its office again. It runs in the background: read the filing shortly after. Needs the Professional plan.',
						action: 'Refresh a filing from its office',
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
					show: { resource: ['trademark', 'filing'], operation: ['get', 'history', 'refresh'] },
				},
			},

			{
				displayName: 'Office',
				name: 'office',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'EU',
				description: 'The office of the filing, as a code such as EU, DE or US',
				displayOptions: { show: { resource: ['filing'], operation: ['import'] } },
			},
			{
				displayName: 'Number',
				name: 'number',
				type: 'string',
				required: true,
				default: '',
				description:
					'The application or registration number at that office. A filing MarkMesh already holds imports on any plan; one it has to look up at the office needs the Professional plan.',
				displayOptions: { show: { resource: ['filing'], operation: ['import'] } },
			},
			{
				displayName: 'Import Into',
				name: 'importInto',
				type: 'options',
				options: [
					{ name: 'A New Trademark', value: 'new' },
					{ name: 'An Existing Trademark', value: 'existing' },
				],
				default: 'new',
				required: true,
				displayOptions: { show: { resource: ['filing'], operation: ['import'] } },
			},
			{
				displayName: 'Trademark ID',
				name: 'importTrademarkId',
				type: 'string',
				required: true,
				default: '',
				description: 'The trademark that gets the filing. Find it with the Trademark resource.',
				displayOptions: {
					show: { resource: ['filing'], operation: ['import'], importInto: ['existing'] },
				},
			},
			{
				displayName: 'Trademark Name',
				name: 'importName',
				type: 'string',
				required: true,
				default: '',
				description: 'The name of the new trademark',
				displayOptions: {
					show: { resource: ['filing'], operation: ['import'], importInto: ['new'] },
				},
			},
			{
				displayName: 'Belongs To',
				name: 'importOwner',
				type: 'options',
				options: [
					{
						name: 'A Client, by ID',
						value: 'clientId',
					},
					{
						name: 'A Client, by Name',
						value: 'clientName',
						description: 'The client of that name, or a new one when there is none',
					},
					{
						name: 'This Workspace',
						value: 'workspace',
						description: 'A mark of your own, without a client',
					},
				],
				default: 'workspace',
				required: true,
				displayOptions: {
					show: { resource: ['filing'], operation: ['import'], importInto: ['new'] },
				},
			},
			{
				displayName: 'Client ID',
				name: 'importClientId',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['filing'],
						operation: ['import'],
						importInto: ['new'],
						importOwner: ['clientId'],
					},
				},
			},
			{
				displayName: 'Client Name',
				name: 'importClientName',
				type: 'string',
				required: true,
				default: '',
				displayOptions: {
					show: {
						resource: ['filing'],
						operation: ['import'],
						importInto: ['new'],
						importOwner: ['clientName'],
					},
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
						name: 'Preview',
						value: 'preview',
						description:
							'See how many marks like a name are filed in a year, or how the registers spell an owner, before you start a watch',
						action: 'Preview a name watch',
					},
					{
						name: 'Start',
						value: 'create',
						description: 'Hear when somebody files a new mark like a name, or an owner files one',
						action: 'Start a name watch',
					},
				],
				default: 'getAll',
			},
			{
				displayName: 'Watch',
				name: 'watchKind',
				type: 'options',
				options: [
					{
						name: 'A Name',
						value: 'name',
						description: 'New marks like it, whoever files them',
					},
					{
						name: 'An Owner',
						value: 'owner',
						description: 'New marks this company files, whatever they are called',
					},
				],
				default: 'name',
				displayOptions: { show: { resource: ['nameWatch'], operation: ['create', 'preview'] } },
			},
			{
				displayName: 'Names',
				name: 'previewNames',
				type: 'string',
				typeOptions: { rows: 3 },
				required: true,
				default: '',
				placeholder: 'NORTHSTAR',
				description:
					"One name, or one owner's name, per line, up to ten. Needs the Professional plan.",
				displayOptions: { show: { resource: ['nameWatch'], operation: ['preview'] } },
			},
			{
				displayName: 'Name',
				name: 'watchedName',
				type: 'string',
				required: true,
				default: '',
				placeholder: 'NORDLICHT',
				description:
					"The name to watch, filed or not, or the owner's. Marks filed before the watch begins are not reported. Needs the Professional plan.",
				displayOptions: { show: { resource: ['nameWatch'], operation: ['create'] } },
			},
			{
				displayName: 'Spellings',
				name: 'ownerNames',
				type: 'string',
				typeOptions: { rows: 3 },
				default: '',
				placeholder: 'Northstar Roasters Inc.',
				description:
					'One per line: the ways the registers write this owner. Only these count. Use Preview to find them. Leave empty for the name alone.',
				displayOptions: {
					show: { resource: ['nameWatch'], operation: ['create'], watchKind: ['owner'] },
				},
			},
			{
				displayName: 'Nice Classes',
				name: 'niceClasses',
				type: 'string',
				default: '',
				placeholder: '9,42',
				description:
					'Comma-separated, 1 to 45. Leave empty for all. Naming classes keeps a common word quiet.',
				displayOptions: { show: { resource: ['nameWatch'], operation: ['create', 'preview'] } },
			},
			{
				displayName: 'Offices',
				name: 'watchOffices',
				type: 'string',
				default: '',
				placeholder: 'EU,DE',
				description:
					'Comma-separated codes. Leave empty for every register MarkMesh holds. The answer says in "registers" where new marks can be seen yet.',
				displayOptions: { show: { resource: ['nameWatch'], operation: ['create', 'preview'] } },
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
						resource: ['client', 'trademark', 'filing', 'watch', 'nameWatch', 'endpoint'],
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
						resource: ['client', 'trademark', 'filing', 'watch', 'nameWatch', 'endpoint'],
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
	if (resource === 'search' && operation === 'conflicts') {
		return await checkNames.call(this, i);
	}

	if (resource === 'search') {
		const q = this.getNodeParameter('query', i) as string;
		const offices = this.getNodeParameter('offices', i, '') as string;
		const limit = this.getNodeParameter('limit', i, 25) as number;

		const qs: IDataObject = { q, limit };

		if (list(offices).length > 0) {
			qs.offices = list(offices).join(',');
		}

		// Only what was set: an option left out keeps the API's default,
		// which is what a workflow saved before 0.5.0 gets too.
		const options = this.getNodeParameter('searchOptions', i, {}) as IDataObject;

		if (options.includeInternational !== undefined) {
			qs.include_international = options.includeInternational;
		}
		if (options.soundsAlike !== undefined) {
			qs.sounds_alike = options.soundsAlike;
		}
		if (list((options.niceClasses as string) ?? '').length > 0) {
			qs.nice_classes = list(options.niceClasses as string).join(',');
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

		if (operation === 'import') {
			return flattenResponse(
				await markMeshApiRequest.call(
					this,
					'POST',
					'/filings/import_from_office',
					importBody.call(this, i),
				),
			);
		}

		if (operation === 'refresh') {
			const id = this.getNodeParameter('recordId', i) as string;
			return flattenResponse(
				await markMeshApiRequest.call(this, 'PATCH', `/filings/${id}/refresh_from_office`, {
					data: { type: 'filing', id, attributes: {} },
				}),
			);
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

	if (resource === 'client') {
		if (operation === 'getAll') {
			return await getAll.call(this, '/clients', i);
		}

		if (operation === 'create') {
			const fields = this.getNodeParameter('clientFields', i, {}) as IDataObject;

			return flattenResponse(
				await markMeshApiRequest.call(this, 'POST', '/clients', {
					data: {
						type: 'client',
						attributes: { ...fields, name: this.getNodeParameter('newClientName', i) as string },
					},
				}),
			);
		}

		if (operation === 'close') {
			const id = this.getNodeParameter('clientId', i) as string;

			return flattenResponse(
				await markMeshApiRequest.call(this, 'PATCH', `/clients/${encodeURIComponent(id)}/close`, {
					data: { type: 'client', id, attributes: {} },
				}),
			);
		}

		if (operation === 'delete') {
			const id = this.getNodeParameter('clientId', i) as string;

			// An empty ID would address the whole collection.
			if (id.trim() === '') {
				throw new NodeOperationError(this.getNode(), 'Enter the ID of the client to delete.', {
					itemIndex: i,
				});
			}

			await markMeshApiRequest.call(this, 'DELETE', `/clients/${encodeURIComponent(id)}`);
			return [{ success: true, id }];
		}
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

			const ownerNames = lines(this.getNodeParameter('ownerNames', i, '') as string);
			const isOwner = this.getNodeParameter('watchKind', i, 'name') === 'owner';

			const attributes: IDataObject = {
				name: this.getNodeParameter('watchedName', i) as string,
				...(isOwner ? { kind: 'owner' } : {}),
				...(isOwner && ownerNames.length > 0 ? { owner_names: ownerNames } : {}),
				...(classes.length > 0 ? { nice_classes: classes.map(Number) } : {}),
				...(offices.length > 0 ? { offices } : {}),
			};

			const response = await markMeshApiRequest.call(this, 'POST', '/name-watches', {
				data: { type: 'name_watch', attributes },
			});

			return flattenResponse(response);
		}

		// One item per name, so a workflow can branch on each of them.
		if (operation === 'preview') {
			const classes = list(this.getNodeParameter('niceClasses', i, '') as string);
			const offices = list(this.getNodeParameter('watchOffices', i, '') as string);

			const response = await markMeshApiRequest.call(this, 'POST', '/name-watches/preview', {
				data: {
					kind: this.getNodeParameter('watchKind', i, 'name') as string,
					names: lines(this.getNodeParameter('previewNames', i) as string),
					...(classes.length > 0 ? { nice_classes: classes.map(Number) } : {}),
					...(offices.length > 0 ? { offices } : {}),
				},
			});

			return (response.previews as IDataObject[]) ?? [];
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

/**
 * One item per proposed name, so a workflow can branch on each of them.
 *
 * `offices` goes on every item: a name without candidates means nothing
 * found only where the offices answered.
 */
async function checkNames(this: IExecuteFunctions, i: number): Promise<IDataObject[]> {
	const names = lines(this.getNodeParameter('names', i) as string);
	const offices = list(this.getNodeParameter('offices', i, '') as string);
	const options = this.getNodeParameter('conflictOptions', i, {}) as IDataObject;
	const classes = list((options.niceClasses as string) ?? '');

	const response = await markMeshApiRequest.call(this, 'POST', '/filings/search_conflicts', {
		data: {
			names,
			limit: this.getNodeParameter('limit', i, 25) as number,
			...(offices.length > 0 ? { offices } : {}),
			...(classes.length > 0 ? { nice_classes: classes.map(Number) } : {}),
			...(options.soundsAlike !== undefined ? { sounds_alike: options.soundsAlike } : {}),
		},
	});

	const byName = (response.candidates_by_name ?? {}) as Record<string, IDataObject[]>;

	return ((response.names as string[]) ?? names).map((name) => ({
		name,
		candidate_count: byName[name]?.length ?? 0,
		candidates: byName[name] ?? [],
		nice_classes: response.nice_classes ?? [],
		offices: response.offices ?? null,
		disclaimer: response.disclaimer ?? null,
	}));
}

/** The flat body of the import: the filing, and the trademark it goes to. */
function importBody(this: IExecuteFunctions, i: number): IDataObject {
	const filing = {
		office: this.getNodeParameter('office', i) as string,
		number: this.getNodeParameter('number', i) as string,
	};

	if (this.getNodeParameter('importInto', i) === 'existing') {
		return { ...filing, trademark_id: this.getNodeParameter('importTrademarkId', i) as string };
	}

	const named = { ...filing, name: this.getNodeParameter('importName', i) as string };

	switch (this.getNodeParameter('importOwner', i)) {
		case 'clientId':
			return { ...named, client_id: this.getNodeParameter('importClientId', i) as string };
		case 'clientName':
			return { ...named, client_name: this.getNodeParameter('importClientName', i) as string };
		default:
			return { ...named, without_client: true };
	}
}

/** One entry per line, without the empty ones. */
function lines(value: string): string[] {
	return value
		.split('\n')
		.map((line) => line.trim())
		.filter((line) => line !== '');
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
