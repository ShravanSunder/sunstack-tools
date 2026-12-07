/** Owned loopback HTTP backend that classifies Authorization headers without storing raw secrets. */
import http from 'node:http';

import { z } from 'zod';

import { jsonObjectSchema, type JsonObject } from '../rulebook/rulebook-fixture-support.ts';
import { responseBody } from '../rulebook/rulebook-process.ts';
import { boundedSdkWait } from '../sdk/sdk-controlled-backend.ts';

export type AuthorizationLabel = 'namespaced' | 'fallback' | 'absent' | 'unexpected';

export interface CapturedAuthorizedRequest {
	readonly raw: string;
	readonly body: JsonObject;
	readonly authorizationPresent: boolean;
	readonly authorizationLabel: AuthorizationLabel;
}

export class EnvCredentialsBackend {
	readonly captures: CapturedAuthorizedRequest[] = [];
	readonly errors: string[] = [];
	private readonly expectedHeaders: ReadonlyMap<
		string,
		Exclude<AuthorizationLabel, 'absent' | 'unexpected'>
	>;
	private readonly server: http.Server;
	private endpointValue = '';

	constructor(options: { readonly namespacedToken: string; readonly fallbackToken: string }) {
		if (
			!options.namespacedToken.trim() ||
			!options.fallbackToken.trim() ||
			options.namespacedToken === options.fallbackToken
		) {
			throw new Error('Distinct nonblank synthetic tokens are required');
		}
		this.expectedHeaders = new Map([
			[`Bearer ${options.namespacedToken}`, 'namespaced'],
			[`Bearer ${options.fallbackToken}`, 'fallback'],
		]);
		this.server = http.createServer((request, response) => {
			void this.receive(request, response).catch((error: unknown) => {
				this.errors.push(error instanceof Error ? error.message : 'Controlled HTTP capture failed');
				response.destroy();
			});
		});
	}

	get endpoint(): string {
		if (!this.endpointValue) throw new Error('Backend has not started');
		return this.endpointValue;
	}

	async start(): Promise<void> {
		await new Promise<void>((resolve, reject) => {
			this.server.once('error', reject);
			this.server.listen(0, '127.0.0.1', () => {
				this.server.off('error', reject);
				resolve();
			});
		});
		const address = this.server.address();
		if (!address || typeof address === 'string') throw new Error('No owned loopback address');
		this.endpointValue = `http://127.0.0.1:${address.port}/systemone`;
	}

	private classifyAuthorization(header: string | undefined): {
		readonly present: boolean;
		readonly label: AuthorizationLabel;
	} {
		if (header === undefined || header === '') return { present: false, label: 'absent' };
		return {
			present: true,
			label: this.expectedHeaders.get(header) ?? 'unexpected',
		};
	}

	private async receive(
		request: http.IncomingMessage,
		response: http.ServerResponse,
	): Promise<void> {
		if (request.method !== 'POST' || request.url !== '/systemone') {
			throw new Error('Unexpected controlled backend route');
		}
		const chunks: Buffer[] = [];
		let size = 0;
		for await (const rawChunk of request) {
			const chunk = z.instanceof(Buffer).parse(rawChunk);
			size += chunk.length;
			if (size > 2_000_000) throw new Error('Controlled request exceeds bound');
			chunks.push(chunk);
		}
		const raw = Buffer.concat(chunks).toString('utf8');
		const body = jsonObjectSchema.parse(JSON.parse(raw));
		const authHeader =
			typeof request.headers['authorization'] === 'string'
				? request.headers['authorization']
				: undefined;
		const classified = this.classifyAuthorization(authHeader);
		this.captures.push({
			raw,
			body,
			authorizationPresent: classified.present,
			authorizationLabel: classified.label,
		});
		response.writeHead(200, { 'content-type': 'application/json' });
		response.end(JSON.stringify(responseBody(body, 0.91)));
	}

	async close(): Promise<void> {
		await boundedSdkWait(
			new Promise<void>((resolve, reject) => {
				this.server.close((error) => (error ? reject(error) : resolve()));
				this.server.closeAllConnections();
			}),
			'owned loopback teardown',
		);
	}
}
