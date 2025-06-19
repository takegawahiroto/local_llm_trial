import { type DIContainer, defineDependency, defineProvider } from "..";
import { type BasicAuthUseCase, type BasicAuthUseCaseDeps, BasicAuthUseCaseImpl } from "./usecase";

export const usecases = {
  BasicAuthUseCase: defineDependency<BasicAuthUseCase>("BasicAuthUseCase"),
};

export const registerBasicAuthUseCase = (container: DIContainer, deps: BasicAuthUseCaseDeps) => {
  container.registerProvider(
    defineProvider(usecases.BasicAuthUseCase, {
      dependencies: {},
      factory: async () => {
        return new BasicAuthUseCaseImpl(deps);
      },
    }),
  );
};
