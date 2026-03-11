# GitHub Repository Setup Instructions

## Create Private Repository on GitHub

### Step 1: Create on GitHub.com
1. Go to https://github.com/new
2. Fill in:
   - Repository name: `onigashima`
   - Description: "Personal AI distribution platform — Self-install + hardware tiers"
   - Visibility: **Private**
3. Click "Create repository"

### Step 2: Push Local Repository

```bash
# Navigate to local repo
cd ~/onigashima

# Add remote (replace with your username)
git remote add origin git@github.com:rdreilly58/onigashima.git

# Verify remote added
git remote -v

# Push to GitHub
git push -u origin main

# Verify (should show 2 commits)
git log --oneline
```

### Step 3: Verify on GitHub
1. Go to https://github.com/rdreilly58/onigashima
2. Should see 2 commits
3. Should see README.md with full project overview

---

## Add Collaborators (Optional)

If you want to add team members:

1. Go to Settings → Collaborators and teams
2. Click "Add people"
3. Search for GitHub username
4. Set permission level (Read / Write / Admin)

---

## Repository Settings Recommendations

### Branch Protection (Optional)
1. Go to Settings → Branches
2. Add rule for `main` branch:
   - Require pull request reviews before merging
   - Require status checks to pass

### Actions (Optional)
1. Enable GitHub Actions in Settings → Actions
2. Create workflow for CI/CD (code quality, tests)

### Issues & Discussions (Optional)
1. Enable Issues for project tracking
2. Enable Discussions for community

---

## What's in the Repo

```
onigashima/
├── README.md                           # Project overview (11K words)
├── GITHUB_SETUP_INSTRUCTIONS.md        # This file
├── .gitignore                          # (To add: OS files, secrets, etc)
├── .github/
│   └── (To add: workflows, templates)
├── docs/                               # (To create: detailed docs)
├── installer/                          # (To create: installer code)
├── cloud/                              # (To create: backend services)
├── marketing/                          # (To create: marketing materials)
└── support/                            # (To create: documentation)
```

---

## Next Steps

### Create Project Board (Recommended)
Track Phase 0 tasks in GitHub Projects:

1. Go to Projects tab
2. Create new project
3. Add template: "Table" view
4. Create columns:
   - To Do
   - In Progress
   - In Review
   - Done

5. Add issues for Phase 0 tasks:
   - [ ] Market validation survey
   - [ ] UI/UX mockups
   - [ ] Technical architecture design
   - [ ] Team/process setup
   - [ ] Legal review

### Create Folders (Via Upload)
Create directory structure:

```bash
cd ~/onigashima

# Create folders
mkdir -p docs installer cloud mobile hardware marketing support .github/workflows

# Create placeholder files
touch docs/README.md installer/README.md cloud/README.md marketing/README.md

# Commit structure
git add -A
git commit -m "chore: Add project directory structure"
git push
```

---

## Team Access

Once repository is created, share with:
- [ ] Project collaborators
- [ ] Design/engineering contractors
- [ ] Beta testers (if needed later)

---

## Useful Commands

```bash
# See current status
git status

# See commit history
git log --oneline

# Create a new branch for feature work
git checkout -b feature/installer-ui

# Make changes, then commit
git add .
git commit -m "feat: Add installer wireframes"
git push -u origin feature/installer-ui

# On GitHub, create Pull Request to review
# Merge when ready
```

---

## Repository Best Practices

1. **Commit messages:** Use conventional commits (feat:, fix:, docs:, etc)
2. **Branches:** Create feature branches for major work
3. **Pull requests:** Review code before merging
4. **Documentation:** Keep README updated
5. **Secrets:** Never commit API keys, passwords, etc
   - Use `.gitignore` to exclude sensitive files
   - Use GitHub Secrets for CI/CD

---

## Help

If you have questions about Git or GitHub:
- GitHub Docs: https://docs.github.com
- Git Cheat Sheet: https://git-scm.com/docs
- GitHub Getting Started: https://github.com/rdreilly58/onigashima (once created)

---

**Ready to push? Go for it!** 🚀
