# Evidence notes for choosing the next story

These are descriptive findings from all seven author-provided monthly archives, October 2019 through April 2020 (Kechinov, n.d.; REES46, n.d.). The analysis processed 411,709,736 event records with 15,639,803 distinct recorded user IDs. It does not cover a full year, establish causes, or measure all online commerce.

1. **Category comparisons need a labeling check first.** Missing category codes fall from 32.4% of November events to 10.5% of December events. Across the complete period, 44,715 of 386,299 product IDs, or 11.6%, have more than one known category code. This makes a pure demand-shift explanation for the changed category mix unsafe without further investigation. See Products, views 10 and 12, and Data quality, views 27 and 30. The dashboard retains each event's recorded label and does not silently harmonize classifications.

2. **No recorded purchase is not proof of no purchasing.** November 15 has 5,737,111 view events and 483,305 cart events but no purchase events. January 2 also has recorded views and carts but no purchases. These dates warrant a recording-coverage investigation; the files alone do not establish the reason. See Overview, views 1 and 3, and their daily tables.

3. **Most buying sessions show limited recorded product comparison.** Of 5,449,934 user-session pairs containing a purchase, 3,137,352, or 57.6%, have exactly one distinct product viewed strictly before the first recorded purchase. This describes within-session browsing, not a person's whole shopping journey. Same-second views are excluded because their order cannot be established. See Sessions, view 21.

4. **The middle session and the average session tell different stories.** Sessions with a recorded cart before purchase have a median observed duration of 4.45 minutes but a mean of 2,728.34 minutes. Across all 89,700,700 recorded user-session pairs, 904,350, or 1.0%, span more than 24 hours. Long-lived IDs or pauses can dominate elapsed-time averages; these durations are not active attention. View 20 shows exact quantiles and allows switching between logarithmic and linear axes.

5. **A visit can be followed by activity months later.** Among the 3,022,290 IDs first observed in October, 1,401,758, or 46.4%, appear in November, and 719,230, or 23.8%, appear in April. By the end of April, 777,335, or 25.7%, have a recorded purchase at some point in the available files. These are first-observed cohorts, not confirmed newly acquired customers. See People and cohorts, views 23 and 26. Later cohorts have shorter follow-up and must be compared at matching observed ages.

6. **Most first-view users have no purchase recorded within seven days, while buyers have a very skewed wait.** Across the available files, 995,707 of 15,069,247 eligible first-view users, or 6.6%, purchase within a complete seven-day follow-up window. Among those buyers, the median elapsed time is 9.3 minutes and the mean is 18.69 hours. Of those same buyers, 665,545, or 66.8%, purchase within the first hour; 206,629, or 20.8%, first purchase after 24 hours. These are elapsed times from the first view in these files, not active browsing time or necessarily the start of a person's shopping process. Views 32 and 33 let readers compare equal follow-up windows and switch between all-viewer and buyers-only denominators.

7. **An initial-session-only measure misses a substantial share of observed buyers.** Among 995,595 seven-day buyers with an unambiguous initial session ID, 413,019, or 41.5%, have no purchase recorded under that initial ID during the window. View 34 compares both measures on the same 15,042,008 eligible users with unambiguous initial IDs. View 35 separately counts session IDs through the first purchase and reports missing-ID exclusions. IDs do not establish distinct physical visits, and these comparisons do not estimate the causal effect of returning.

8. **Quality restrictions change the population enough to matter.** Applying all the displayed data-quality restrictions together retains 3,272,483 first-view users, or 21.7% of the baseline cohort, with a seven-day purchase reach of 5.2%, versus 6.6% for the baseline. The combined conditions require known and stable entry-product labels, an unambiguous initial session lasting at most 24 observed hours, and no flagged recording date in the follow-up window. View 38 exposes the retained counts and each individual rule. The difference is a comparison of selected populations, not proof that one rate is the corrected truth.

All counts and denominators are available in the dashboard's CSV exports, the [original aggregate bundle](data/eda.json), and the [seven-day journey bundle](data/journeys.json). The source notes and reproducible processing steps are in [README.md](README.md).

## Sources

Kechinov, M. (n.d.). _eCommerce behavior data from multi category store_ [Data set]. [Kaggle](https://www.kaggle.com/datasets/mkechinov/ecommerce-behavior-data-from-multi-category-store).

REES46. (n.d.). _Marketplace event archives_. [Original monthly files](https://data.rees46.com/datasets/marketplace/).
