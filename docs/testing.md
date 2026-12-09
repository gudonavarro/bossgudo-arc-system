# Testing

The project has two kinds of automated tests.

| Kind | Tool | Command | What it covers |
|---|---|---|---|
| Unit and integration | Node test runner (`node:test`) + supertest | `npm test` | Models, money, booking rules, API routes |
| End-to-end (system) | Playwright | `npm run test:e2e` | The 22 black-box test cases in Chapter 8, clicked through in a real browser |

## End-to-end tests

`npm run test:e2e` does three things:

1. Builds the app into `.output-e2e` with `tests/e2e/e2e.env`, not the real `.env`, so no real database address or password ends up in the test build.
2. Starts a throwaway MongoDB in memory and seeds it with a test admin account, one ₱3,000 pond package and a payment FAQ (`tests/e2e/fixtures.mjs`). The script stops if the database is not on this computer.
3. Runs the test cases in Chromium against `http://localhost:3100`.

It never uses the live site or the real database. The in-memory database is deleted when the run ends.

The first run downloads Chromium (`npx playwright install chromium`) and a MongoDB 7.0 test binary (about 600 MB, downloaded once).

After a run, `npm run test:e2e:report` opens the HTML report. If a test fails, the report includes a screenshot and a step-by-step trace.

### Test cases

The cases follow one booking from start to finish, so they run in this order:

| Order | ID | Test case |
|---|---|---|
| 1 | TC-CUS-01 | Registration creates a customer account |
| 2 | TC-CUS-03 | Login with invalid credentials is refused |
| 3 | TC-CUS-02 | Login with valid credentials |
| 4 | TC-CUS-04 | Booking a predefined package confirms the booking |
| 5 | TC-CUS-08 | The 50% down payment receipt waits for verification |
| 6 | TC-CUS-05 | Custom pond (2 layers, 2 m × 3 m, filtration) is priced ₱6,900 |
| 7 | TC-CUS-06 | A farm visit can be booked |
| 8 | TC-CUS-07 | Only available dates can be chosen; a booked date is unavailable |
| 9 | TC-CUS-09 | My Bookings shows booking and payment status |
| 10 | TC-ADM-01 | Admin login opens the dashboard |
| 11 | TC-ADM-02 | The admin can view customer bookings |
| 12 | TC-ADM-03 | Verifying the down payment marks it Partially Paid |
| 13 | TC-ADM-04 | Status goes Confirmed → Ongoing → Completed |
| 14 | TC-ADM-05 | A ₱500 delivery fee gives a ₱3,500 total and ₱2,000 balance |
| 15 | TC-CUS-10 | The customer sees progress, delivery fee and balance |
| 16 | TC-CUS-11 | The customer uploads the final payment receipt |
| 17 | TC-ADM-06 | Verifying the final payment marks the booking Paid |
| 18 | TC-ADM-07 | The completed, paid booking shows "All done" |
| 19 | TC-ADM-08 | The admin can view the customer's records |
| 20 | TC-ADM-09 | Verified payments appear in the sales records |
| 21 | TC-CUS-12 | The chatbot answers a frequently asked question |
| 22 | TC-ADM-10 | A customer cannot open the admin dashboard (403) |

TC-CUS-10 and TC-CUS-11 come after the admin cases because the balance can only be paid once the owner has finished the service and added the delivery fee.
