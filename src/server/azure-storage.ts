// Azure Blob Storage, through the VM's managed identity: there is no key to keep.

let cachedToken: { value: string; expires: number } | null = null;

/** A storage token from the VM's managed identity (Azure instance metadata). */
async function storageToken(): Promise<string> {
  if (cachedToken && cachedToken.expires - 300_000 > Date.now()) return cachedToken.value;
  const response = await fetch(
    "http://169.254.169.254/metadata/identity/oauth2/token?api-version=2018-02-01&resource=https://storage.azure.com/",
    { headers: { Metadata: "true" }, signal: AbortSignal.timeout(5000) },
  );
  if (!response.ok) throw new Error(`Managed identity token failed: ${response.status}`);
  const body = (await response.json()) as { access_token: string; expires_on: string };
  cachedToken = { value: body.access_token, expires: Number(body.expires_on) * 1000 };
  return cachedToken.value;
}

export const containerUrl = (account: string, container: string) => `https://${account}.blob.core.windows.net/${container}`;

export async function storageHeaders(extra: Record<string, string> = {}): Promise<Record<string, string>> {
  return { Authorization: `Bearer ${await storageToken()}`, "x-ms-version": "2023-11-03", ...extra };
}
