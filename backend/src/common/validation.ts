import { ValidationPipe } from '@nestjs/common';
import { flattenValidation, ValidationFailed } from './exception.filter';

/** Unknown properties are refused, so a client can never set organizationId or status through a body. */
export const createValidationPipe = () =>
  new ValidationPipe({
    transform: true,
    whitelist: true,
    forbidNonWhitelisted: true,
    exceptionFactory: (errors) => new ValidationFailed(flattenValidation(errors)),
  });
