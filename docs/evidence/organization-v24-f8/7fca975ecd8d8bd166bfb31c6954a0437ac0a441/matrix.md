# F8 responsive matrix

All lengths are CSS px. Name/title shows rendered line counts. Document shows scroll ranges before hydration and after hydration, first for baseline then candidate. Local is candidate scrollWidth minus clientWidth after hydration. Each pair uses the same synthetic personnel and the production app shell. All candidate states also check both identity and navigation boundaries.

| Case     | Width | Text | Card      | Name space | Name/title | Document pre/post | Local | Screenshots                                                                                           |
| -------- | ----: | ---: | --------- | ---------- | ---------- | ----------------- | ----: | ----------------------------------------------------------------------------------------------------- |
| business |   360 | 100% | 150 → 156 | 130 → 142  | 2/3 → 2/3  | 0/0 → 0/0         |  2594 | [Before](images/before/business-360-100-card.png) · [After](images/after/business-360-100-card.png)   |
| business |   360 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  3238 | [Before](images/before/business-360-200-card.png) · [After](images/after/business-360-200-card.png)   |
| business |   390 | 100% | 164 → 170 | 144 → 156  | 2/3 → 2/3  | 0/0 → 0/0         |  2802 | [Before](images/before/business-390-100-card.png) · [After](images/after/business-390-100-card.png)   |
| business |   390 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  3208 | [Before](images/before/business-390-200-card.png) · [After](images/after/business-390-200-card.png)   |
| business |   430 | 100% | 164 → 170 | 144 → 156  | 2/3 → 2/3  | 0/0 → 0/0         |  2762 | [Before](images/before/business-430-100-card.png) · [After](images/after/business-430-100-card.png)   |
| business |   430 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  3168 | [Before](images/before/business-430-200-card.png) · [After](images/after/business-430-200-card.png)   |
| business |   630 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 0/0 → 0/0         |  2940 | [Before](images/before/business-630-100-card.png) · [After](images/after/business-630-100-card.png)   |
| business |   630 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  2972 | [Before](images/before/business-630-200-card.png) · [After](images/after/business-630-200-card.png)   |
| business |   768 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 0/0 → 0/0         |  2818 | [Before](images/before/business-768-100-card.png) · [After](images/after/business-768-100-card.png)   |
| business |   768 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  2866 | [Before](images/before/business-768-200-card.png) · [After](images/after/business-768-200-card.png)   |
| business |  1280 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 399/399 → 0/0     |  2322 | [Before](images/before/business-1280-100-card.png) · [After](images/after/business-1280-100-card.png) |
| business |  1280 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 876/876 → 0/0     |  2386 | [Before](images/before/business-1280-200-card.png) · [After](images/after/business-1280-200-card.png) |
| business |  1366 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 455/455 → 0/0     |  2236 | [Before](images/before/business-1366-100-card.png) · [After](images/after/business-1366-100-card.png) |
| business |  1366 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 790/790 → 0/0     |  2300 | [Before](images/before/business-1366-200-card.png) · [After](images/after/business-1366-200-card.png) |
| business |  1440 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 522/522 → 0/0     |  2162 | [Before](images/before/business-1440-100-card.png) · [After](images/after/business-1440-100-card.png) |
| business |  1440 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 886/886 → 0/0     |  2226 | [Before](images/before/business-1440-200-card.png) · [After](images/after/business-1440-200-card.png) |
| academic |   360 | 100% | 150 → 156 | 130 → 142  | 2/3 → 2/3  | 0/0 → 0/0         |  1172 | [Before](images/before/academic-360-100-card.png) · [After](images/after/academic-360-100-card.png)   |
| academic |   360 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  1528 | [Before](images/before/academic-360-200-card.png) · [After](images/after/academic-360-200-card.png)   |
| academic |   390 | 100% | 164 → 170 | 144 → 156  | 2/3 → 2/3  | 0/0 → 0/0         |  1268 | [Before](images/before/academic-390-100-card.png) · [After](images/after/academic-390-100-card.png)   |
| academic |   390 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  1498 | [Before](images/before/academic-390-200-card.png) · [After](images/after/academic-390-200-card.png)   |
| academic |   430 | 100% | 164 → 170 | 144 → 156  | 2/3 → 2/3  | 0/0 → 0/0         |  1228 | [Before](images/before/academic-430-100-card.png) · [After](images/after/academic-430-100-card.png)   |
| academic |   430 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  1458 | [Before](images/before/academic-430-200-card.png) · [After](images/after/academic-430-200-card.png)   |
| academic |   630 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 0/0 → 0/0         |  1226 | [Before](images/before/academic-630-100-card.png) · [After](images/after/academic-630-100-card.png)   |
| academic |   630 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  1258 | [Before](images/before/academic-630-200-card.png) · [After](images/after/academic-630-200-card.png)   |
| academic |   768 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 0/0 → 0/0         |  1104 | [Before](images/before/academic-768-100-card.png) · [After](images/after/academic-768-100-card.png)   |
| academic |   768 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 0/0 → 0/0         |  1152 | [Before](images/before/academic-768-200-card.png) · [After](images/after/academic-768-200-card.png)   |
| academic |  1280 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 399/399 → 0/0     |   608 | [Before](images/before/academic-1280-100-card.png) · [After](images/after/academic-1280-100-card.png) |
| academic |  1280 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 876/876 → 0/0     |   672 | [Before](images/before/academic-1280-200-card.png) · [After](images/after/academic-1280-200-card.png) |
| academic |  1366 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 455/455 → 0/0     |   522 | [Before](images/before/academic-1366-100-card.png) · [After](images/after/academic-1366-100-card.png) |
| academic |  1366 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 790/790 → 0/0     |   586 | [Before](images/before/academic-1366-200-card.png) · [After](images/after/academic-1366-200-card.png) |
| academic |  1440 | 100% | 176 → 192 | 156 → 178  | 2/3 → 1/2  | 522/522 → 0/0     |   448 | [Before](images/before/academic-1440-100-card.png) · [After](images/after/academic-1440-100-card.png) |
| academic |  1440 | 200% | 192 → 192 | 172 → 178  | 3/5 → 3/4  | 886/886 → 0/0     |   512 | [Before](images/before/academic-1440-200-card.png) · [After](images/after/academic-1440-200-card.png) |
