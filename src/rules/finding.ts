// A rule that returns no finding did not fire. That is not proof: its input may have been missing.
export interface Finding {
  rule: 'R2' | 'R5' | 'R6';
  evidence: string;
}
