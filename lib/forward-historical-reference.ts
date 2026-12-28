// Independent real ETF price-only screening, not Forward or a promotion decision.
// Source: ops-state 22c74eb6bc25b91f8a8d17d28e04a971f0975f5e market-data.json.
export const HISTORICAL_REFERENCE = [
  {
    "id": "VS13-v1.0",
    "cagr": 0.19894632270711843,
    "dd": -0.41990313958401393,
    "sharpe": 0.6798772252211466,
    "sortino": 0.9139235750272111,
    "calmar": 0.47379098642655754,
    "recovery_sessions": 495,
    "underwater_end": 143,
    "crash2020": -0.17116673149246153,
    "y2022": -0.18535467900006108
  },
  {
    "id": "VS12-v1.0",
    "cagr": 0.23095350059990283,
    "dd": -0.38708624379420553,
    "sharpe": 0.7584147932739866,
    "sortino": 1.029700079874696,
    "calmar": 0.5966461074310078,
    "recovery_sessions": 507,
    "underwater_end": 143,
    "crash2020": -0.1711667314924613,
    "y2022": -0.18535467900006097
  },
  {
    "id": "VT30-v1.0",
    "cagr": 0.1692540991539755,
    "dd": -0.3329767412979032,
    "sharpe": 0.7007968291747203,
    "sortino": 0.9380584155553549,
    "calmar": 0.5083060711515267,
    "recovery_sessions": 507,
    "underwater_end": 290,
    "crash2020": -0.17116673149246142,
    "y2022": -0.06681450140161294
  },
  {
    "id": "TQQQ-BH-v1.0",
    "cagr": 0.2812810456323793,
    "dd": -0.8175454442813597,
    "sharpe": 0.7095953611221728,
    "sortino": 1.0000529401592855,
    "calmar": 0.3440555477373267,
    "recovery_sessions": 767,
    "underwater_end": 143,
    "crash2020": -0.6982890055903781,
    "y2022": -0.791979799194373
  },
  {
    "id": "QQQ-BH-v1.0",
    "cagr": 0.1776635677751226,
    "dd": -0.3561721824797638,
    "sharpe": 0.801221098584981,
    "sortino": 1.1366952920622488,
    "calmar": 0.4988137100943213,
    "recovery_sessions": 519,
    "underwater_end": 56,
    "crash2020": -0.2806987931471019,
    "y2022": -0.3307025260776675
  }
] as const;
