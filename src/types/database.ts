export type Json =
  | string
  | number
  | boolean
  | null
  | { [key: string]: Json | undefined }
  | Json[]

export type Database = {
  // Allows to automatically instantiate createClient with right options
  // instead of createClient<Database, { PostgrestVersion: 'XX' }>(URL, KEY)
  __InternalSupabase: {
    PostgrestVersion: "17.1"
  }
  graphql_public: {
    Tables: {
      [_ in never]: never
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      graphql: {
        Args: {
          extensions?: Json
          operationName?: string
          query?: string
          variables?: Json
        }
        Returns: Json
      }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
  public: {
    Tables: {
      analysis_logs: {
        Row: {
          created_at: string
          fail_reason: string | null
          id: string
          item_id: string | null
          parsed: Json | null
          raw_text: string | null
          status: string | null
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          fail_reason?: string | null
          id?: string
          item_id?: string | null
          parsed?: Json | null
          raw_text?: string | null
          status?: string | null
          user_id: string
        }
        Update: {
          created_at?: string
          fail_reason?: string | null
          id?: string
          item_id?: string | null
          parsed?: Json | null
          raw_text?: string | null
          status?: string | null
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "analysis_logs_item_id_fkey"
            columns: ["item_id"]
            isOneToOne: false
            referencedRelation: "items"
            referencedColumns: ["id"]
          },
        ]
      }
      categories: {
        Row: {
          created_at: string
          id: string
          name: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          id?: string
          name: string
          user_id: string
        }
        Update: {
          created_at?: string
          id?: string
          name?: string
          user_id?: string
        }
        Relationships: []
      }
      items: {
        Row: {
          brand: string | null
          category_id: string | null
          created_at: string
          id: string
          image_key: string
          memo: string | null
          normalized_name: string
          price: number | null
          product_name: string
          source_link: string | null
          tags: string[] | null
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          brand?: string | null
          category_id?: string | null
          created_at?: string
          id?: string
          image_key: string
          memo?: string | null
          normalized_name: string
          price?: number | null
          product_name: string
          source_link?: string | null
          tags?: string[] | null
          updated_at?: string
          user_id: string
        }
        Update: {
          brand?: string | null
          category_id?: string | null
          created_at?: string
          id?: string
          image_key?: string
          memo?: string | null
          normalized_name?: string
          price?: number | null
          product_name?: string
          source_link?: string | null
          tags?: string[] | null
          updated_at?: string
          user_id?: string
        }
        Relationships: [
          {
            foreignKeyName: "items_category_id_fkey"
            columns: ["category_id"]
            isOneToOne: false
            referencedRelation: "categories"
            referencedColumns: ["id"]
          },
        ]
      }
      profiles: {
        Row: {
          created_at: string
          nickname: string
          nickname_key: string
          updated_at: string
          user_id: string
        }
        ComputedFields: never
        Insert: {
          created_at?: string
          nickname: string
          nickname_key: string
          updated_at?: string
          user_id: string
        }
        Update: {
          created_at?: string
          nickname?: string
          nickname_key?: string
          updated_at?: string
          user_id?: string
        }
        Relationships: []
      }
    }
    Views: {
      [_ in never]: never
    }
    Functions: {
      check_nickname: { Args: { p_name: string }; Returns: Json }
      consume_parse_quota: {
        Args: {
          p_limit_global_daily: number
          p_limit_user_daily: number
          p_limit_user_hourly: number
          p_user_id: string
          p_weight: number
        }
        Returns: Json
      }
      consume_purchase_link_quota: {
        Args: {
          p_limit_global_daily: number
          p_limit_user_daily: number
          p_limit_user_hourly: number
          p_user_id: string
        }
        Returns: Json
      }
      detach_failure_records: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      ensure_profile: { Args: Record<PropertyKey, never>; Returns: Json }
      finalize_account_deletion: {
        Args: {
          p_posthog_pending: boolean
          p_reason: string
          p_reason_text: string
          p_user_id: string
        }
        Returns: string
      }
      get_deletion_progress: { Args: { p_user_id: string }; Returns: boolean }
      list_orphan_item_images: {
        Args: Record<PropertyKey, never>
        Returns: string[]
      }
      list_posthog_delete_retries: {
        Args: { p_limit?: number }
        Returns: {
          attempts: number
          distinct_id: string
        }[]
      }
      lookup_signup_identity: {
        Args: { p_email?: string; p_provider: string; p_provider_id: string }
        Returns: Json
      }
      mark_deletion_unlinked: {
        Args: { p_user_id: string }
        Returns: undefined
      }
      record_parse_failure: {
        Args: {
          p_len?: number
          p_llm_status?: number
          p_reason: string
          p_user_id: string
        }
        Returns: undefined
      }
      record_purchase_link_failure: {
        Args: {
          p_len?: number
          p_llm_status?: number
          p_reason: string
          p_user_id: string
        }
        Returns: undefined
      }
      record_purchase_link_run: {
        Args: { p_run: Json; p_user_id: string }
        Returns: undefined
      }
      record_purchase_link_run_error: {
        Args: { p_created_at: string; p_error_code: string; p_user_id: string }
        Returns: undefined
      }
      resolve_posthog_delete_retry: {
        Args: { p_distinct_id: string; p_done: boolean }
        Returns: undefined
      }
      set_nickname: { Args: { p_name: string }; Returns: Json }
    }
    Enums: {
      [_ in never]: never
    }
    CompositeTypes: {
      [_ in never]: never
    }
  }
}

type DatabaseWithoutInternals = Omit<Database, "__InternalSupabase">

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] &
        DefaultSchema["Views"])
    ? (DefaultSchema["Tables"] &
        DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
        Row: infer R
      }
      ? R
      : never
    : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Insert: infer I
      }
      ? I
      : never
    : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends (DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never) = never,
> = DefaultSchemaTableNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
    ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
        Update: infer U
      }
      ? U
      : never
    : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends (DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never) = never,
> = DefaultSchemaEnumNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
    ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
    : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends (PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never) = never,
> = PublicCompositeTypeNameOrOptions extends {
  schema: keyof DatabaseWithoutInternals
}
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
    ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
    : never

export const Constants = {
  graphql_public: {
    Enums: {},
  },
  public: {
    Enums: {},
  },
} as const
