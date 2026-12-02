/** Which data the Explorer reads: the labeled demonstration set when asked for or when no market client is configured. */
export function explorerMode(requested: string | null | undefined, hasClient: boolean): 'demo' | 'verified' {
  return requested === 'demo' || !hasClient ? 'demo' : 'verified';
}
