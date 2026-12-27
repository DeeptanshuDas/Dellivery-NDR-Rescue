export function cost(mode: string, n: number, resolved: number) {
  const known = mode === "deterministic";
  return {
    currency: "USD",
    provider: known ? 0 : null,
    channel: 0,
    allocatedInfrastructure: null,
    incrementalPerCase: known && n ? 0 : null,
    incrementalPerResolution: known && resolved ? 0 : null,
    fullyLoadedPerCase: null,
    perRescue: null,
    providerTokens: known ? 0 : null,
  };
}
