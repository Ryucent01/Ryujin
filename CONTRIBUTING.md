# Contributing to Ryujin

Thank you for your interest in contributing to the **Ryujin Autonomous Agent Ecosystem**! We welcome contributions from developers, researchers, and automation enthusiasts.

## Code of Conduct

Maintain a respectful, open, and collaborative environment across all issues, pull requests, and discussions.

## Getting Started

1. **Fork & Clone** the repository:
   ```bash
   git clone https://github.com/Ryucent01/Ryujin.git
   cd Ryujin
   ```

2. **Install Dependencies**:
   ```bash
   npm install
   cd bouncer && npm install && cd ..
   ```

3. **Configure Environment**:
   Copy `.env.local.template` to `.env.local` and add your required keys:
   ```bash
   cp .env.local.template .env.local
   ```

## Development Workflow

- **Branching**: Create a feature branch for your changes: `git checkout -b feature/my-new-feature`
- **Testing**: Ensure all unit tests pass before submitting changes:
  ```bash
  npm test
  ```
- **Linting & Code Style**: Adhere to modern TypeScript conventions and existing project layout.

## Submitting Pull Requests

1. Keep pull requests focused and atomic.
2. Provide a clear title following conventional commit guidelines (`feat: ...`, `fix: ...`, `docs: ...`).
3. Describe the change, why it is needed, and how it was tested.
4. Ensure CI tests pass cleanly.

## License

By contributing to Ryujin, you agree that your contributions will be licensed under the project's [MIT License](LICENSE).
