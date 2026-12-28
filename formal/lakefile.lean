import Lake
open Lake DSL

package «hybrid_pqc_formal» where
  -- pure Lean 4 core (no Mathlib dependency)

@[default_target]
lean_lib «HybridPQC» where
  roots := #[`HybridPQC]
