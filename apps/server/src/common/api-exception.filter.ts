import { ArgumentsHost, Catch, ExceptionFilter, HttpException, HttpStatus, Logger } from '@nestjs/common'
import { createApiErrorBody } from '@rs/common'
import { Prisma } from '../generated/prisma/client'
import type { Request, Response } from 'express'
import { API_ERROR_CODES, inferErrorCode } from './error-codes'
import { logRequestPath } from './logging.config'

/**
 * 全局异常过滤器 —— **只有一个 `@Catch()`**。
 *
 * 参考项目按异常类型分了三个（`@Catch()` / `@Catch(HttpException)` / `@Catch(UnauthorizedException)`），
 * 结果 401 与 500 的输出形状不同，前端要写两套解析。原因很直接：
 * Nest 的过滤器**具体优先于泛化**，`@Catch(UnauthorizedException)` 会把本该由统一过滤器处理的分支抢走。
 * 想要"唯一契约"，出口就只能有一个。
 * `timestamp` 由 createApiErrorBody 在组装响应时生成，为 ISO 8601 UTC 字符串；
 * 与成功响应共用时间格式，不在 Filter 中重复生成或覆盖。
 */
@Catch()
export class ApiExceptionFilter implements ExceptionFilter {
  private readonly logger = new Logger(ApiExceptionFilter.name)

  catch(exception: unknown, host: ArgumentsHost): void {
    const context = host.switchToHttp()
    const response = context.getResponse<Response>()
    const request = context.getRequest<Request>()
    const { status, message, errorCode } = describeException(exception)
    const traceId = request.traceId
    const where = `[${traceId ?? '-'}] ${request.method} ${logRequestPath(request.url)} → ${status}`

    // Nest 的 404 文案会重复原始 URL。日志只写稳定错误码，避免从文案再次带出分享凭据。
    if (status >= HttpStatus.INTERNAL_SERVER_ERROR) {
      this.logger.error(`${where} ${errorCode}`, exception instanceof Error ? exception.stack : undefined)
    } else {
      this.logger.warn(`${where} ${errorCode}`)
    }

    // 用 originalUrl：request.url 在 setGlobalPrefix('api') 下不含前缀，
    // 而前端排查时要看到的是"浏览器里那条路径"（/api/auth/me 而不是 /auth/me）
    // 注意两个码的分工：`response.status()` 是 **HTTP 状态码**（协议层结局），
    // 传给 `createApiErrorBody` 的 `code` 是**业务码**（语义层结局）。
    // 目前两者数值一致（HTTP 500 ↔ code 500），保持"看一眼就能对上"；
    // 将来若出现"HTTP 仍然 200、但业务失败"的接口，只改这里的 `code` 即可，不必动 HTTP 状态。
    response.status(status).json(
      createApiErrorBody({
        message,
        code: status,
        path: request.originalUrl ?? request.url,
        errorCode,
        traceId,
      }),
    )
  }
}

/**
 * 从异常里取出「给用户看的一句话」与「机器可读的错误码」。
 *
 * 错误码来源有两处，优先显式声明的：
 * 1. 业务里 `throw new UnauthorizedException(msg, { errorCode })` —— Nest 12 会把 `errorCode`
 *    带进 `getResponse()` 的 body（`HttpExceptionOptions.errorCode`，见 `@nestjs/common` 类型定义）；
 * 2. 没声明时按状态码兜底（`inferErrorCode`），保证前端**永远**拿得到 `errorCode`，不必写 `?? 'unknown'`。
 */
function describeException(exception: unknown): { status: number; message: string; errorCode: string } {
  if (exception instanceof HttpException) {
    const status = exception.getStatus()
    const body = exception.getResponse()

    const explicitCode =
      typeof body === 'object' && body !== null && 'errorCode' in body
        ? (body as { errorCode?: string }).errorCode
        : undefined

    // class-validator 校验失败时 message 是字符串数组，取第一条；
    // 前端按 errorCode 分支，这条文案只是给人看的提示
    const rawMessage = typeof body === 'string' ? body : (body as { message?: string | string[] }).message
    const message = Array.isArray(rawMessage) ? (rawMessage[0] ?? '请求参数不合法') : (rawMessage ?? exception.message)

    return { status, message, errorCode: explicitCode ?? inferErrorCode(status) }
  }

  if (exception instanceof Prisma.PrismaClientKnownRequestError) {
    if (exception.code === 'P2002') {
      return {
        status: HttpStatus.CONFLICT,
        message: '数据已存在，请检查唯一字段',
        errorCode: API_ERROR_CODES.COMMON_UNIQUE_CONFLICT,
      }
    }

    if (exception.code === 'P2003') {
      return {
        status: HttpStatus.CONFLICT,
        message: '关联数据不存在，或当前数据仍被其他数据引用',
        errorCode: API_ERROR_CODES.COMMON_RELATION_CONFLICT,
      }
    }

    if (exception.code === 'P2025') {
      return {
        status: HttpStatus.CONFLICT,
        message: '操作所需的数据不存在或已发生变化',
        errorCode: API_ERROR_CODES.COMMON_STATE_CONFLICT,
      }
    }
  }

  // 非 HttpException（真正的意外）：**不把内部错误信息透给调用方**，只给稳定文案 + 兜底码，
  // 细节留在上面那条 error 日志里（配合 traceId 定位）
  return {
    status: HttpStatus.INTERNAL_SERVER_ERROR,
    message: '服务器内部错误',
    errorCode: API_ERROR_CODES.INTERNAL_ERROR,
  }
}
