export interface AuthedTarget {
  token: string;
  baseUrl: string;
}

export class ApiError extends Error {
  constructor(
    public status: number,
    message: string
  ) {
    super(message);
  }
}

export async function apiFetch<T = unknown>(
  target: AuthedTarget,
  path: string,
  init?: RequestInit
): Promise<T> {
  let res: Response;
  try {
    res = await fetch(`${target.baseUrl}${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${target.token}`,
        "Content-Type": "application/json",
        ...init?.headers,
      },
    });
  } catch {
    throw new ApiError(0, `Cannot reach DevOrbit at ${target.baseUrl}`);
  }
  if (res.status === 401 || res.status === 403) {
    throw new ApiError(res.status, "Not authorized — run `devorbit auth login` with a valid token");
  }
  if (!res.ok) throw new ApiError(res.status, `DevOrbit API error (${res.status})`);
  return (await res.json()) as T;
}
