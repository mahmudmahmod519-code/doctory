# Doctory Test Suite

This folder contains the complete test suite for the Doctory backend.

## Structure

```
test/
├── unit/                    # Unit tests (mocked dependencies, no database)
│   ├── auth/
│   ├── User/
│   ├── patient/
│   ├── doctor/
│   ├── admin/
│   ├── Booking/
│   ├── BookingItem/
│   ├── Review/
│   ├── Report/
│   ├── DeletionRequest/
│   ├── DoctorPortfolio/
│   ├── DoctorWork/
│   └── Notification/
├── integration/             # Integration tests (real database, HTTP endpoints)
│   ├── auth/
│   ├── User/
│   ├── patient/
│   ├── doctor/
│   ├── admin/
│   ├── Booking/
│   ├── BookingItem/
│   ├── Review/
│   ├── Report/
│   ├── DeletionRequest/
│   ├── DoctorPortfolio/
│   ├── DoctorWork/
│   └── Notification/
├── e2e/                     # End-to-end tests (full application flow)
│   ├── auth/
│   ├── User/
│   ├── patient/
│   ├── doctor/
│   └── admin/
├── helpers/                 # Test helpers
│   ├── auth.js              # User creation, JWT signing, auth cookies
│   ├── db.js                # Database connection, clear, drop
│   └── factories.js         # Test data factories
├── mocks/                   # Mock services (AI, email, etc.)
├── globalSetup.js           # Global test setup (runs once)
├── globalTeardown.js        # Global test teardown (runs once)
└── setup.js                 # Per-suite setup
```

## Running Tests

```bash
# All tests
npm test

# Unit tests only
npm run test:unit

# Integration tests only
npm run test:integration

# E2E tests only
npm run test:e2e

# With coverage
npm run test:coverage
```

## Test Database

Integration and E2E tests use a separate test database:
- Default: `mongodb://127.0.0.1:27017/doctory_test`
- Override: Set `TEST_MONGO_URI` environment variable

## Writing Tests

### Unit Tests
- Mock all external dependencies (models, services)
- Test controller logic in isolation
- Fast, no database required

### Integration Tests
- Use real database (test database)
- Test HTTP endpoints with supertest
- Verify database state after operations

### E2E Tests
- Full application flow
- Test multiple endpoints together
- Verify complete user journeys

## Helpers

### `helpers/auth.js`
- `createUser(overrides)` — Create a test user
- `signAccessToken(user)` — Sign a JWT token
- `authCookie(user)` — Build cookie header
- `authHeaders(user)` — Build full auth headers

### `helpers/db.js`
- `connect()` — Connect to test database
- `disconnect()` — Close connection
- `clear()` — Remove all documents
- `drop()` — Drop entire database

## Current Test Coverage

### User Module ✅
- **Unit tests:** `test/unit/User/user.controller.test.js`
  - updateProfile
  - deleteAccount
  - enable2fa
  - disable2fa
  - changeRole
- **Integration tests:** `test/integration/User/user.api.test.js`
  - PATCH /api/user/profile
  - DELETE /api/user/account
  - POST /api/user/2fa/enable
  - POST /api/user/2fa/disable
  - POST /api/user/change-role

### Other Modules
- Most test files are `test.todo()` placeholders
- Implement tests as features are completed

## Best Practices

1. **Unit tests first** — Test controller logic in isolation
2. **Integration tests second** — Test HTTP endpoints
3. **E2E tests last** — Test complete user flows
4. **Clean database** — Use `clear()` in `beforeEach`
5. **Descriptive names** — Test names should describe the scenario
6. **Arrange-Act-Assert** — Structure tests clearly

## Notes

- Tests use Jest as the test runner
- Supertest for HTTP assertions
- Mongoose for database operations
- All tests run in parallel by default
