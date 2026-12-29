export function userDisplayName(id: string, name: string | null): string | null {
  if (id === "local-board" && (!name || name === "Board" || name === "Local Board" || name === "Local user")) return "SquadIA";
  return name;
}
