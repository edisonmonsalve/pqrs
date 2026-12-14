import type {
  CreateUserInput,
  DataResponse,
  PaginatedResponse,
  UpdateUserInput,
  UserDto,
} from '@pqr/shared';
import { apiRequest } from './http';

export interface ListUsersParams {
  page: number;
  pageSize: number;
  search?: string;
}

export const usersApi = {
  list(params: ListUsersParams) {
    const searchParams = new URLSearchParams({
      page: String(params.page),
      pageSize: String(params.pageSize),
    });

    if (params.search) {
      searchParams.set('search', params.search);
    }

    return apiRequest<PaginatedResponse<UserDto>>(`/users?${searchParams.toString()}`);
  },

  create(input: CreateUserInput) {
    return apiRequest<DataResponse<UserDto>>('/users', {
      method: 'POST',
      body: input,
    });
  },

  update(id: string, input: UpdateUserInput) {
    return apiRequest<DataResponse<UserDto>>(`/users/${id}`, {
      method: 'PATCH',
      body: input,
    });
  },
};
