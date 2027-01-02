# Domain definitions

- **`guest`**: No account; public context only
- **`registered_free`**: Account + DOB; 1 personal combo/day
- **`pro`**: Active sub or trial
- **`personalization_level`**: Count of seeds used / max available (NOT win probability)
- **`pulso_del_dia`**: TRM + city weather/AQI + Fit D-1 + weekday
- **`seed_breakdown`**: JSON of inputs → digits for explain UI
- **`cutoff`**: draw_time_COT - cutoff_minutes_before
- **`match_exact`**: number (+ series if required) equal
- **`match_approx`**: lottery-specific aproximación rules
- **`match_invertido`**: digit permutation rules where game allows
- **`context_stale`**: DailyContextFeed age > 6h
- **`honesty_baseline`**: empirical hit rate ≈ random for UI transparency
- **`colombia_only_v1`**: Copy/legal/geo soft for CO
- **`no_wagering`**: Never accept bets or sell tickets in-app
