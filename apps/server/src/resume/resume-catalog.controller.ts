import { Controller, Get, Query } from '@nestjs/common'
import { Authorize } from '../auth/casl.guard'
import { CurrentUser } from '../auth/decorators/current-user.decorator'
import { API_ERROR_CODES } from '../common/error-codes'
import type { AuthUser } from '../common/http-context'
import {
  managedResumeListSchema,
  type ManagedResumeListDto,
  publishedResumeListSchema,
  type PublishedResumeListDto,
} from './dto/resume-list.schema'
import { ResumeCatalogService } from './resume-catalog.service'

/** 发布清单不同于本人草稿和匿名公开读取，单独声明路由授权。 */
@Controller('resume')
export class ResumeCatalogController {
  constructor(private readonly catalog: ResumeCatalogService) {}

  /** 身份决定聚合范围，客户端不能指定其他工作区或扩大统计范围。 */
  @Get('overview')
  overview(@CurrentUser() currentUser: AuthUser) {
    return this.catalog.overview(currentUser)
  }

  /** 管理员可看全站已发布摘要。链接、正文与作者联系方式不进入响应。 */
  @Get('published')
  @Authorize({
    operation: ['view', 'Resume.Publications'],
    message: '当前身份不能查看全站发布清单',
    errorCode: API_ERROR_CODES.RESUME_VIEW_FORBIDDEN,
  })
  listPublished(
    @CurrentUser() currentUser: AuthUser,
    @Query({ schema: publishedResumeListSchema }) query: PublishedResumeListDto,
  ) {
    return this.catalog.listPublished(currentUser, query)
  }

  /** 超管单独检索所有有效工作区；本人列表不接受扩大范围的参数。 */
  @Get('managed')
  @Authorize({
    operation: ['manage', 'Resume.All'],
    message: '只有超级管理员可以管理全站简历',
    errorCode: API_ERROR_CODES.RESUME_VIEW_FORBIDDEN,
  })
  listManaged(@Query({ schema: managedResumeListSchema }) query: ManagedResumeListDto) {
    return this.catalog.listManaged(query)
  }
}
