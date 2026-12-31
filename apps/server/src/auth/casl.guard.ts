import {
  applyDecorators,
  type CanActivate,
  type ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import type { Request } from 'express'
import { API_ERROR_CODES, type ApiErrorCode } from '../common/error-codes'
import { createAbilityForUser, type CaslOperation } from './casl-ability'

interface CaslPolicy {
  operation: CaslOperation
  message: string
  errorCode: ApiErrorCode
}

const routePolicy = Reflector.createDecorator<CaslPolicy>()

/** 在全局 JWT Guard 恢复身份后，执行当前路由显式声明的授权策略。 */
@Injectable()
export class CaslGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const user = context.switchToHttp().getRequest<Request>().user
    if (!user) {
      throw new UnauthorizedException('未登录', { errorCode: API_ERROR_CODES.AUTH_TOKEN_MISSING })
    }

    const policy = this.reflector.get(routePolicy, context.getHandler())
    if (!policy) {
      throw new ForbiddenException('接口未声明授权策略')
    }

    const ability = createAbilityForUser(user)
    if (ability.cannot(...policy.operation)) {
      throw new ForbiddenException(policy.message, { errorCode: policy.errorCode })
    }

    return true
  }
}

/** 声明路由策略时同时装配 Guard，确保策略参与实际请求处理。 */
export function Authorize(policy: CaslPolicy): MethodDecorator {
  return applyDecorators(routePolicy(policy), UseGuards(CaslGuard))
}
