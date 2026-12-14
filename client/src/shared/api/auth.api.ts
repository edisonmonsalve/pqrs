import type { AuthUser, DataResponse, LoginInput, LoginResponse } from '@pqr/shared';
import { apiRequest } from './http';

export const authApi = {
  login(input: LoginInput) {
    return apiRequest<DataResponse<LoginResponse>>('/auth/login', {
      method: 'POST',
      body: input,
    });
  },

  me() {
    return apiRequest<DataResponse<AuthUser>>('/auth/me');
  },

  logout() {
    return apiRequest<void>('/auth/logout', { method: 'POST' });
  },
};
