# Task: Replace "Logged in as: User" with userDetails.name, remove currentUser dependency

## Plan Steps (Approved ✅)

### Step 1: Refactor public/app.js [DONE]
- Update login/register to populate `userDetails.name` from auth metadata (remove 'User' fallback)
- Change chat welcome message to always use `userDetails.name`
- Refactor `currentUser` → `authUser` (minimal auth preservation)
- Update all `currentUser` references (redirects, logout, storage, faculty checks)

### Step 2: Update public/faculty.html [DONE]
- Nav user display uses `userDetails.name` from localStorage/local var

### Step 3: Test [DONE]
- Register/login → mentor select → user details form
- Verify chat shows "Logged in as: [FORM NAME]" (not auth name)
- Faculty redirect/nav works
- Logout clears properly

### Step 4: Cleanup [DONE]
- Remove duplicate script.js if unused
- Verify no regressions

**Status: Complete**

*Updated: $(date)*
