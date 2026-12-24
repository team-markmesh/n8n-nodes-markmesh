import type {
	IDataObject,
	IExecuteFunctions,
	IHookFunctions,
	ILoadOptionsFunctions,
	IHttpRequestMethods,
	IHttpRequestOptions,
	IWebhookFunctions,
} from 'n8n-workflow';
import { NodeApiError } from 'n8n-workflow';

type Ctx = IExecuteFunctions | IHookFunctions | ILoadOptionsFunctions | IWebhookFunctions;

/** JSON:API media type. MarkMesh rejects a plain application/json body on write routes. */
export const JSON_API = 'application/vnd.api+json';

/**
 * The customer-facing event vocabulary, mirrored from the API.
 *
 * Hard-coded rather than fetched: n8n renders this list while the user
 * is building a workflow, and a dropdown that needs a live round-trip to
 * populate is a dropdown that is empty when the network hiccups. The
 * list changes about never; the API rejects anything outside it, so a
 * drift here fails loudly at registration rather than silently.
 */
export const EVENT_TYPES = [
	'filed',
	'published',
	'registered',
	'renewed',
	'abandoned',
	'expired',
	'owner_changed',
	'renewal_reminder',
	'renewal_overdue',
	'name_watch.match',
] as const;

/** Labels that do not follow from the value. */
const EVENT_LABELS: Record<string, string> = {
	'name_watch.match': 'New Mark Like a Watched Name',
};

export function eventTypeOptions() {
	return EVENT_TYPES.map((value) => ({
		name:
			EVENT_LABELS[value] ??
			value
				.split('_')
				.map((word) => word.charAt(0).toUpperCase() + word.slice(1))
				.join(' '),
		value,
	}));
}

/** One authenticated request against the MarkMesh API. */
export async function markMeshApiRequest(
	this: Ctx,
	method: IHttpRequestMethods,
	endpoint: string,
	body: IDataObject | undefined = undefined,
	qs: IDataObject = {},
): Promise<IDataObject> {
	const credentials = await this.getCredentials('markMeshApi');
	const baseUrl = (credentials.baseUrl as string).replace(/\/+$/, '');

	const options: IHttpRequestOptions = {
		method,
		url: `${baseUrl}/api/v1${endpoint}`,
		headers: {
			Accept: JSON_API,
		},
		qs,
		json: true,
	};

	if (body !== undefined) {
		options.body = body;
		(options.headers as IDataObject)['Content-Type'] = JSON_API;
	}

	try {
		return (await this.helpers.httpRequestWithAuthentication.call(
			this,
			'markMeshApi',
			options,
		)) as IDataObject;
	} catch (error) {
		const failure =
			error instanceof NodeApiError ? error : new NodeApiError(this.getNode(), error as never);
		const reason = refusal(error as IDataObject);

		// n8n's own text for a 4xx is "Bad request - please check your
		// parameters". MarkMesh says what is wrong ("This filing is already
		// in your workspace.", "… needs the Professional plan"), so that is
		// what the canvas shows.
		if (reason !== '') {
			failure.message = reason;
		}

		throw failure;
	}
}

/** The reasons in a JSON:API error answer, wherever n8n keeps the body. */
function refusal(error: IDataObject): string {
	const cause = error.cause as IDataObject | undefined;
	const body = ((error.context as IDataObject | undefined)?.data ??
		(cause?.response as IDataObject | undefined)?.data ??
		(error.response as IDataObject | undefined)?.data) as IDataObject | undefined;

	if (!Array.isArray(body?.errors)) {
		return '';
	}

	return (body.errors as IDataObject[])
		.map(({ detail, title }) => detail ?? title)
		.filter((text) => typeof text === 'string' && text !== '')
		.join(' ');
}

/**
 * Flattens one JSON:API resource object into the flat shape n8n users
 * expect to see in the data panel.
 *
 * Leaving raw JSON:API in place would make every downstream expression
 * read `$json.data.attributes.status` — correct, and miserable to write
 * in a visual editor.
 */
export function flattenResource(resource: IDataObject): IDataObject {
	const attributes = (resource.attributes as IDataObject) ?? {};
	return { id: resource.id, ...attributes };
}

/** Flattens a JSON:API collection or single-resource response. */
export function flattenResponse(response: IDataObject): IDataObject[] {
	const data = response.data;

	if (Array.isArray(data)) {
		return data.map((item) => flattenResource(item as IDataObject));
	}

	if (data && typeof data === 'object') {
		return [flattenResource(data as IDataObject)];
	}

	return [];
}
