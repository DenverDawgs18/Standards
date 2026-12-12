import { api } from "./projects";

export interface User {
  username: string;
  displayName: string;
}

export async function me(): Promise<User | null> {
  try {
    return (await api<{ user: User | null }>("/api/auth/me")).user;
  } catch {
    return null;
  }
}
export async function register(username: string, password: string, displayName: string): Promise<User> {
  return (await api<{ user: User }>("/api/auth/register", { method: "POST", body: JSON.stringify({ username, password, displayName }) })).user;
}
export async function login(username: string, password: string): Promise<User> {
  return (await api<{ user: User }>("/api/auth/login", { method: "POST", body: JSON.stringify({ username, password }) })).user;
}
export async function logout(): Promise<void> {
  await api("/api/auth/logout", { method: "POST" });
}
