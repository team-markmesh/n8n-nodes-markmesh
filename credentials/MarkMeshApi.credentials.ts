import type {
	IAuthenticateGeneric,
	ICredentialTestRequest,
	ICredentialType,
	Icon,
	INodeProperties,
} from 'n8n-workflow';

export class MarkMeshApi implements ICredentialType {
	name = 'markMeshApi';

	displayName = 'MarkMesh API';

	// Themed pair rather than a bare filename: n8n renders credentials
	// on both light and dark backgrounds, and a single asset is legible
	// on only one of them.
	icon: Icon = { light: 'file:markmesh.svg', dark: 'file:markmesh.dark.svg' };

	documentationUrl = 'https://markmesh.com/api/docs';

	properties: INodeProperties[] = [
		{
			displayName: 'API Key',
			name: 'apiKey',
			type: 'string',
			typeOptions: { password: true },
			default: '',
			required: true,
			description:
				'Create one under API › Keys in MarkMesh. Keys starting mm_live_ act on your live workspace; mm_test_ keys act on your sandbox. The key decides which workspace this connection reaches — there is nothing else to configure.',
		},
		{
			displayName: 'Base URL',
			name: 'baseUrl',
			type: 'string',
			default: 'https://markmesh.com',
			required: true,
			description: 'Change this only if you have been given a different MarkMesh host',
		},
	];

	// Bearer for every request. The API infers the actor from the key
	// prefix, so there is no separate account or environment field to get
	// out of step with the key.
	authenticate: IAuthenticateGeneric = {
		type: 'generic',
		properties: {
			headers: {
				Authorization: '=Bearer {{$credentials.apiKey}}',
			},
		},
	};

	// `/introspect` is the right probe: it is API-key-only, it costs
	// nothing, and it answers "which workspace is this key for?" — so a
	// wrong or revoked key fails in the credential dialog rather than
	// halfway through the user's first execution.
	test: ICredentialTestRequest = {
		request: {
			baseURL: '={{$credentials.baseUrl}}',
			url: '/api/v1/introspect',
			method: 'GET',
		},
	};
}
